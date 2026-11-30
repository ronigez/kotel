import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthConfigDto, LogoutDto } from '@kotel/shared';
import type { AppConfig } from '../config/env.ts';
import { requireAuth, sessionCookieName } from '../http/access.ts';
import { AppError } from '../http/errors.ts';
import type { AuthService } from './auth-service.ts';
import type { AuthProvider } from './provider.ts';

const LOGIN_COOKIE = 'kotel_login';
const AUTH_RATE_LIMIT = { max: 30, timeWindow: 60_000 };

const loginQuerySchema = z.object({ returnTo: z.string().max(500).optional() });

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { config: AppConfig; authService: AuthService; provider: AuthProvider },
): void {
  const { config, authService, provider } = deps;
  const secure = config.session.cookieSecure;
  const sessionCookie = sessionCookieName(secure);

  app.get('/api/auth/config', { config: { access: 'public' } }, async (): Promise<AuthConfigDto> => {
    return {
      mode: config.auth.mode,
      devPersonas: config.auth.mode === 'dev' ? provider.listPersonas?.() ?? [] : [],
      temporaryStorage: config.db.driver === 'pglite' && config.db.pgliteDataDir.startsWith('memory://'),
    };
  });

  app.get(
    '/api/auth/login',
    { config: { access: 'public', rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      if (config.auth.mode === 'setup') {
        return reply.redirect('/login?error=setup_required');
      }
      const query = loginQuerySchema.safeParse(request.query);
      try {
        const { attemptId, redirectUrl } = await authService.beginLogin(query.success ? query.data.returnTo : '/');
        reply.setCookie(LOGIN_COOKIE, attemptId, {
          httpOnly: true,
          secure,
          // Lax ולא Strict: ה-Cookie חייב להישלח כשהדפדפן חוזר מספק ההזדהות.
          sameSite: 'lax',
          path: '/api/auth',
          maxAge: 600,
        });
        return await reply.redirect(redirectUrl);
      } catch (error) {
        request.log.error({ err: error }, 'Login initiation failed');
        return reply.redirect('/login?error=provider_unavailable');
      }
    },
  );

  app.get(
    '/api/auth/callback',
    { config: { access: 'public', rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      const attemptId = request.cookies[LOGIN_COOKIE];
      reply.clearCookie(LOGIN_COOKIE, { path: '/api/auth' });
      try {
        const result = await authService.completeLogin(
          attemptId,
          new URL(request.url, config.http.publicUrl),
          { ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
        );
        reply.setCookie(sessionCookie, result.sessionToken, {
          httpOnly: true,
          secure,
          sameSite: 'lax',
          path: '/',
          expires: result.expiresAt,
        });
        return await reply.redirect(result.returnTo);
      } catch (error) {
        const code = error instanceof AppError && error.code === 'ACCOUNT_DISABLED' ? 'account_disabled' : 'login_failed';
        if (!(error instanceof AppError)) {
          request.log.error({ err: error }, 'Login callback failed');
        }
        return reply.redirect(`/login?error=${code}`);
      }
    },
  );

  app.post('/api/auth/logout', async (request, reply): Promise<LogoutDto> => {
    const context = requireAuth(request);
    const result = await authService.logout(context, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });
    reply.clearCookie(sessionCookie, { path: '/' });
    return { redirectUrl: result.redirectUrl };
  });
}
