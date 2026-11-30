import * as oidc from 'openid-client';
import type { OidcConfig } from '../config/env.ts';
import type { AuthProvider, AuthenticatedIdentity, LoginTransient, StartLoginResult } from './provider.ts';
import { readClaimPath } from './roles.ts';

/**
 * הזדהות מול ספק OIDC ארגוני (Keycloak או כל ספק תואם).
 *
 * התהליך הוא Authorization Code עם PKCE. הטוקנים מגיעים לשרת בלבד ולא עוברים
 * לדפדפן. המימוש נשען על התקן ולא על יכולות ייחודיות ל-Keycloak.
 */
export class OidcAuthProvider implements AuthProvider {
  readonly kind = 'oidc' as const;
  private discovery: Promise<oidc.Configuration> | null = null;

  constructor(private readonly options: OidcConfig) {}

  /**
   * טוען את הגדרות הספק בשימוש הראשון ולא בעליית השרת, כדי שהאפליקציה תעלה
   * גם אם ה-Keycloak לא זמין לרגע. כישלון לא נשמר, והניסיון הבא ינסה שוב.
   */
  private getConfiguration(): Promise<oidc.Configuration> {
    if (!this.discovery) {
      const execute = this.options.allowInsecureHttp ? [oidc.allowInsecureRequests] : [];
      this.discovery = oidc
        .discovery(new URL(this.options.issuerUrl), this.options.clientId, this.options.clientSecret, undefined, {
          execute,
          timeout: 10,
        })
        .catch((error: unknown) => {
          this.discovery = null;
          throw error;
        });
    }
    return this.discovery;
  }

  async startLogin({ redirectUri }: { redirectUri: string }): Promise<StartLoginResult> {
    const configuration = await this.getConfiguration();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();

    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: redirectUri,
      scope: this.options.scopes,
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
    return { redirectUrl: url.href, transient: { state, nonce, codeVerifier } };
  }

  async completeLogin({
    callbackUrl,
    transient,
  }: {
    callbackUrl: URL;
    transient: LoginTransient;
  }): Promise<AuthenticatedIdentity> {
    const configuration = await this.getConfiguration();
    const tokens = await oidc.authorizationCodeGrant(configuration, callbackUrl, {
      expectedState: transient.state,
      expectedNonce: transient.nonce ?? undefined,
      pkceCodeVerifier: transient.codeVerifier ?? undefined,
      idTokenExpected: true,
    });

    const idClaims = tokens.claims();
    if (!idClaims) {
      throw new Error('The identity provider did not return an ID token');
    }
    let claims: Record<string, unknown> = { ...idClaims };
    if (this.options.useUserinfo) {
      const userinfo = await oidc.fetchUserInfo(configuration, tokens.access_token, idClaims.sub);
      claims = { ...claims, ...userinfo };
    }

    const pickString = (key: string): string | null => {
      const value = claims[key];
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
    };

    return {
      subject: idClaims.sub,
      displayName: pickString(this.options.nameClaim) ?? pickString('preferred_username') ?? idClaims.sub,
      email: pickString('email'),
      groups: readClaimPath(claims, this.options.roleClaimPath),
      idToken: tokens.id_token ?? null,
    };
  }

  async buildLogoutUrl({
    idToken,
    postLogoutRedirectUri,
  }: {
    idToken: string | null;
    postLogoutRedirectUri: string;
  }): Promise<string | null> {
    const configuration = await this.getConfiguration();
    if (!configuration.serverMetadata().end_session_endpoint) {
      return null;
    }
    const parameters: Record<string, string> = { post_logout_redirect_uri: postLogoutRedirectUri };
    if (idToken) parameters.id_token_hint = idToken;
    return oidc.buildEndSessionUrl(configuration, parameters).href;
  }
}
