import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { DevPersonaDto } from '@kotel/shared';
import type { AuthProvider, AuthenticatedIdentity, LoginTransient, StartLoginResult } from './provider.ts';

/**
 * הזדהות לסביבת הפיתוח בלבד: בוחרים משתמש דמה במקום להתחבר מול Keycloak.
 *
 * טעינת ההגדרות חוסמת את המצב הזה ב-production, כך שאי אפשר להפעיל אותו
 * ברשת הסגורה גם בטעות. התהליך עובר באותו מסלול כמו OIDC (state, Session,
 * מיפוי קבוצות לתפקיד), כדי ששאר המערכת תיבדק בדיוק כמו שתרוץ.
 */

interface DevPersona extends DevPersonaDto {
  isAdmin: boolean;
}

const PERSONAS: readonly DevPersona[] = [
  {
    id: 'dana',
    displayName: 'דנה לוי',
    role: 'user',
    isAdmin: false,
    description: 'משתמשת רגילה',
  },
  {
    id: 'yoav',
    displayName: 'יואב כהן',
    role: 'user',
    isAdmin: false,
    description: 'משתמש רגיל',
  },
  {
    id: 'noa',
    displayName: 'נועה ברק',
    role: 'admin',
    isAdmin: true,
    description: 'מנהלת Flow',
  },
];

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export class DevAuthProvider implements AuthProvider {
  readonly kind = 'dev' as const;

  /** @param adminGroup הקבוצה שמשתמש הדמה המנהל משויך אליה, כדי שמיפוי התפקידים ייבדק באמת. */
  constructor(private readonly adminGroup: string) {}

  listPersonas(): DevPersonaDto[] {
    return PERSONAS.map(({ id, displayName, role, description }) => ({ id, displayName, role, description }));
  }

  async startLogin(): Promise<StartLoginResult> {
    const state = randomBytes(24).toString('base64url');
    return {
      redirectUrl: `/dev-login?state=${encodeURIComponent(state)}`,
      transient: { state, nonce: null, codeVerifier: null },
    };
  }

  async completeLogin({
    callbackUrl,
    transient,
  }: {
    callbackUrl: URL;
    transient: LoginTransient;
  }): Promise<AuthenticatedIdentity> {
    const state = callbackUrl.searchParams.get('state') ?? '';
    if (!safeEqual(state, transient.state)) {
      throw new Error('The state value does not match the login attempt');
    }
    const persona = PERSONAS.find((candidate) => candidate.id === callbackUrl.searchParams.get('persona'));
    if (!persona) {
      throw new Error('The requested demo user does not exist');
    }
    return {
      subject: `dev:${persona.id}`,
      displayName: persona.displayName,
      email: `${persona.id}@dev.local`,
      groups: persona.isAdmin ? [this.adminGroup] : [],
      idToken: null,
    };
  }

  async buildLogoutUrl(): Promise<string | null> {
    return null;
  }
}
