import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

/**
 * ספק OIDC מדומה לבדיקות. מתנהג כמו Keycloak בחלקים שהמערכת משתמשת בהם:
 * Discovery, JWKS, החלפת קוד בטוקן עם אימות PKCE, ו-ID Token חתום.
 * כך תהליך ההתחברות המלא נבדק בלי Keycloak ובלי רשת.
 */

export interface FakeUser {
  sub: string;
  name: string;
  email?: string;
  groups?: string[];
}

interface IssuedCode {
  codeChallenge: string;
  nonce: string | null;
  redirectUri: string;
  user: FakeUser;
}

export interface FakeIdp {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** מדמה משתמש שהתחבר בהצלחה אצל הספק, ומחזיר את הקוד שהספק היה שולח חזרה. */
  issueCode(authorizationUrl: string, user: FakeUser): string;
  /** גורם לטוקן הבא להכיל nonce שגוי, כדי לבדוק שהמערכת דוחה אותו. */
  corruptNextNonce(): void;
  tokenRequests: number;
  close(): Promise<void>;
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

export async function startFakeIdp(): Promise<FakeIdp> {
  const clientId = 'kotel';
  const clientSecret = 'test-client-secret';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, IssuedCode>();
  let corruptNonce = false;
  let issuer = '';

  const state = { tokenRequests: 0 };

  const server: Server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', issuer);
      const json = (status: number, body: unknown): void => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      };

      if (url.pathname === '/realms/org/.well-known/openid-configuration') {
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
          token_endpoint: `${issuer}/protocol/openid-connect/token`,
          jwks_uri: `${issuer}/protocol/openid-connect/certs`,
          end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        });
      }

      if (url.pathname === '/realms/org/protocol/openid-connect/certs') {
        return json(200, { keys: [jwk] });
      }

      if (url.pathname === '/realms/org/protocol/openid-connect/token' && request.method === 'POST') {
        state.tokenRequests += 1;
        const form = new URLSearchParams(await readBody(request));
        const basic = request.headers.authorization?.startsWith('Basic ')
          ? Buffer.from(request.headers.authorization.slice(6), 'base64').toString('utf8').split(':')
          : null;
        const sentId = basic ? decodeURIComponent(basic[0] ?? '') : form.get('client_id');
        const sentSecret = basic ? decodeURIComponent(basic[1] ?? '') : form.get('client_secret');
        if (sentId !== clientId || sentSecret !== clientSecret) {
          return json(401, { error: 'invalid_client' });
        }

        const code = form.get('code') ?? '';
        const issued = codes.get(code);
        codes.delete(code);
        if (!issued || issued.redirectUri !== form.get('redirect_uri')) {
          return json(400, { error: 'invalid_grant' });
        }
        const challenge = createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url');
        if (challenge !== issued.codeChallenge) {
          return json(400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
        }

        const claims: Record<string, unknown> = {
          name: issued.user.name,
          preferred_username: issued.user.sub,
          email: issued.user.email,
          groups: issued.user.groups ?? [],
        };
        if (issued.nonce) {
          claims.nonce = corruptNonce ? 'not-the-nonce-you-sent' : issued.nonce;
        }
        corruptNonce = false;

        const idToken = await new SignJWT(claims)
          .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
          .setIssuer(issuer)
          .setAudience(clientId)
          .setSubject(issued.user.sub)
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(privateKey);

        return json(200, {
          access_token: randomBytes(16).toString('hex'),
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken,
        });
      }

      return json(404, { error: 'not_found' });
    })().catch((error: unknown) => {
      response.writeHead(500);
      response.end(String(error));
    });
  });

  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/realms/org`;

  return {
    issuer,
    clientId,
    clientSecret,
    get tokenRequests() {
      return state.tokenRequests;
    },
    issueCode(authorizationUrl, user) {
      const url = new URL(authorizationUrl);
      const code = randomBytes(16).toString('hex');
      codes.set(code, {
        codeChallenge: url.searchParams.get('code_challenge') ?? '',
        nonce: url.searchParams.get('nonce'),
        redirectUri: url.searchParams.get('redirect_uri') ?? '',
        user,
      });
      return code;
    },
    corruptNextNonce() {
      corruptNonce = true;
    },
    close() {
      return new Promise<void>((resolvePromise, reject) => {
        server.close((error) => (error ? reject(error) : resolvePromise()));
      });
    },
  };
}
