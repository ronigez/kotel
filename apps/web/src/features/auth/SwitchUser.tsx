import { useQuery } from '@tanstack/react-query';
import type { AuthConfigDto } from '@kotel/shared';
import { api } from '../../lib/api.ts';
import { SWITCH_USER_FLAG, loginUrl } from './session.tsx';

/** החלפת משתמש דמה. מוצג רק בסביבת הפיתוח. */
export function SwitchUser() {
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<AuthConfigDto>('/api/auth/config') });
  if (config.data?.mode !== 'dev') return null;
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      onClick={() => {
        sessionStorage.setItem(SWITCH_USER_FLAG, '1');
        window.location.assign(loginUrl('/'));
      }}
    >
      החלפת משתמש
    </button>
  );
}
