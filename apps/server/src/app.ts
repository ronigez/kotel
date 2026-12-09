import { sep } from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { ApiErrorBody, ErrorCode } from '@kotel/shared';
import { registerAuthRoutes } from './auth/auth-routes.ts';
import { AuthService } from './auth/auth-service.ts';
import { DevAuthProvider } from './auth/dev-provider.ts';
import { OidcAuthProvider } from './auth/oidc-provider.ts';
import type { AuthProvider } from './auth/provider.ts';
import { SessionService } from './auth/session-service.ts';
import type { AppConfig } from './config/env.ts';
import type { Database } from './db/client.ts';
import { registerAccessControl } from './http/access.ts';
import { AppError } from './http/errors.ts';
import { UserRateLimiter } from './http/user-rate-limit.ts';
import { AdminService } from './modules/admin/admin-service.ts';
import { registerAuditRoutes } from './modules/audit/audit-routes.ts';
import { AuditService } from './modules/audit/audit-service.ts';
import { CommentsService } from './modules/comments/comments-service.ts';
import { registerCommunityApiRoutes } from './modules/community/community-routes.ts';
import { registerCubesRoutes } from './modules/cubes/cubes-routes.ts';
import { CubesService } from './modules/cubes/cubes-service.ts';
import { GamificationService } from './modules/gamification/gamification-service.ts';
import { registerHealthRoutes } from './modules/health/health-routes.ts';
import { InquiriesService } from './modules/inquiries/inquiries-service.ts';
import { NotificationsService } from './modules/notifications/notifications-service.ts';
import { registerCommunityRoutes } from './modules/points/community-routes.ts';
import { PointsService } from './modules/points/points-service.ts';
import { ReportsService } from './modules/reports/reports-service.ts';
import { registerRequestsRoutes } from './modules/requests/requests-routes.ts';
import { RequestsService } from './modules/requests/requests-service.ts';
import { UpdatesService } from './modules/updates/updates-service.ts';
import { PublicUsers } from './modules/users/public-users.ts';
import { registerUsersRoutes } from './modules/users/users-routes.ts';
import { UsersService } from './modules/users/users-service.ts';

export interface AppDependencies {
  config: AppConfig;
  database: Database;
  /** אפשר להזריק ספק הזדהות אחר. משמש בבדיקות. */
  authProvider?: AuthProvider;
  /** שעון שאפשר להחליף בבדיקות. */
  now?: () => Date;
}

function createAuthProvider(config: AppConfig): AuthProvider {
  if (config.auth.mode === 'oidc') {
    return new OidcAuthProvider(config.auth.oidc!);
  }
  return new DevAuthProvider(config.auth.adminGroups[0]!);
}

/** מספר מציין כמה שרתי Proxy עומדים לפני האפליקציה. רק הכותרות שלהם נחשבות אמינות. */
function toTrustProxyOption(value: boolean | number): boolean | ((address: string, hop: number) => boolean) {
  return typeof value === 'number' ? (_address, hop) => hop < value : value;
}

function errorBody(code: ErrorCode, message: string, fields?: Record<string, string>): ApiErrorBody {
  return { error: fields ? { code, message, fields } : { code, message } };
}

/** הופך שגיאות ולידציה של Zod למפה של שדה והודעה, כדי שהממשק יציג אותן ליד השדה. */
function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  return fields;
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config, database } = deps;
  const now = deps.now ?? (() => new Date());

  const app = Fastify({
    logger: {
      level: config.log.level,
      redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'],
    },
    trustProxy: toTrustProxyOption(config.http.trustProxy),
    bodyLimit: 1_048_576,
  });

  const webDistDir = config.http.webDistDir;

  /*
   * מטפלי השגיאות נרשמים ראשונים, לפני כל נתיב ולפני כל תוסף.
   * Fastify מצמיד לכל נתיב את מטפל השגיאות שקיים ברגע שהנתיב נרשם. מטפל שנרשם
   * מאוחר יותר לא חל על נתיבים קודמים, והם מחזירים את פורמט השגיאה המובנה,
   * שחושף פרטים פנימיים.
   */
  app.setErrorHandler((error: FastifyError | AppError | ZodError, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.fields));
    }
    if (error instanceof ZodError) {
      return reply.code(400).send(errorBody('VALIDATION_FAILED', 'חלק מהשדות לא תקינים', zodFields(error)));
    }
    const statusCode = (error as FastifyError).statusCode ?? 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(errorBody('VALIDATION_FAILED', 'הבקשה לא תקינה'));
    }
    // פרטי השגיאה נשמרים בלוג בלבד. המשתמש מקבל הודעה כללית בלי מידע פנימי.
    request.log.error({ err: error }, 'Unexpected server error');
    return reply.code(500).send(errorBody('INTERNAL_ERROR', 'משהו השתבש אצלנו. נסו שוב בעוד רגע'));
  });

  app.setNotFoundHandler((request, reply) => {
    const isPageRequest = request.method === 'GET' && !request.url.startsWith('/api/');
    if (webDistDir && isPageRequest) {
      // הניווט מתבצע בצד הלקוח, ולכן כל נתיב שאינו קובץ מקבל את עמוד האפליקציה.
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    }
    return reply.code(404).send(errorBody('NOT_FOUND', 'הכתובת לא נמצאה'));
  });

  const isHttps = config.http.publicUrl.protocol === 'https:';
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        // הכול נטען מהשרת עצמו. אין CDN ואין מקור חיצוני, גם לא בטעות.
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(isHttps ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    hsts: isHttps ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cookie);

  await app.register(rateLimit, {
    global: true,
    max: config.http.rateLimitMax,
    timeWindow: 60_000,
    errorResponseBuilder: () => new AppError(429, 'RATE_LIMITED', 'יותר מדי בקשות. נסו שוב בעוד דקה'),
  });

  const provider = deps.authProvider ?? createAuthProvider(config);
  const sessions = new SessionService(database.db, config.session, now);
  const audit = new AuditService(database.db);
  const notifications = new NotificationsService(database.db);
  const points = new PointsService(database.db, notifications);
  const usersService = new UsersService(database.db, points);
  const gamification = new GamificationService(database.db, points, notifications);
  const publicUsers = new PublicUsers(points);
  const cubes = new CubesService(database.db, audit, publicUsers, now);
  const requests = new RequestsService(database.db, points, notifications, audit, gamification, now);
  const comments = new CommentsService(database.db, points, notifications, audit, publicUsers, gamification, cubes, now);
  const inquiries = new InquiriesService(database.db, points, notifications, audit, publicUsers, comments, gamification, cubes, now);
  const updates = new UpdatesService(database.db, audit, notifications, publicUsers, cubes, now);
  const reports = new ReportsService(database.db, audit, requests, inquiries, comments, now);
  const admin = new AdminService(database.db, points, sessions, audit, now);
  const authService = new AuthService(database.db, config, provider, sessions, usersService, audit, now);

  registerAccessControl(app, {
    sessions,
    cookieSecure: config.session.cookieSecure,
    userRateLimiter: new UserRateLimiter(config.http.userRateLimitMax),
  });

  registerHealthRoutes(app, { database });
  registerAuthRoutes(app, { config, authService, provider });
  registerUsersRoutes(app, { usersService, audit });
  registerAuditRoutes(app, { audit });
  registerRequestsRoutes(app, { requests });
  registerCommunityRoutes(app, { points, notifications, gamification, now });
  registerCommunityApiRoutes(app, { inquiries, comments, updates, reports, gamification, admin, points, usersService, now });
  registerCubesRoutes(app, { cubes, updates, inquiries });

  if (webDistDir) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      setHeaders(reply, filePath) {
        if (filePath.includes(`${sep}assets${sep}`)) {
          // לקבצים ב-assets יש hash בשם, ולכן אפשר לשמור אותם במטמון לתמיד.
          reply.header('cache-control', 'public, max-age=31536000, immutable');
        } else {
          reply.header('cache-control', 'no-cache');
        }
      },
    });
  }

  return app;
}
