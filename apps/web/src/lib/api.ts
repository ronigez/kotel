import type { ApiErrorBody, ErrorCode } from '@kotel/shared';

/**
 * שכבת התקשורת היחידה עם השרת. כל הבקשות עוברות כאן, כדי שטוקן ה-CSRF
 * והטיפול בשגיאות יהיו במקום אחד ולא יתפזרו בין המסכים.
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isUnauthenticated(): boolean {
    return this.status === 401;
  }
}

let csrfToken: string | null = null;

/** נקרא אחרי טעינת פרטי המשתמש. הטוקן נשמר בזיכרון בלבד ולא ב-localStorage. */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'אין חיבור לשרת. בדקו את הרשת ונסו שוב');
  }

  if (response.status >= 502 && response.status <= 504) {
    // ה-Proxy ענה, אבל השרת שמאחוריו לא זמין.
    throw new ApiError(response.status, 'NETWORK_ERROR', 'השרת לא זמין כרגע. נסו שוב בעוד רגע');
  }
  if (!response.ok) {
    const parsed = await response
      .json()
      .then((value) => value as ApiErrorBody)
      .catch(() => null);
    throw new ApiError(
      response.status,
      parsed?.error?.code ?? 'INTERNAL_ERROR',
      parsed?.error?.message ?? 'משהו השתבש. נסו שוב בעוד רגע',
      parsed?.error?.fields,
    );
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  delete: <T>(url: string) => request<T>('DELETE', url),
};
