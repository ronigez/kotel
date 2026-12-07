import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router';
import type { AuthConfigDto } from '@kotel/shared';
import { FullPage, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { loginUrl, useSession } from './session.tsx';

export function LoginPage() {
  const session = useSession();
  const authConfig = useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api.get<AuthConfigDto>('/api/auth/config'),
  });
  const [params] = useSearchParams();
  const returnTo = params.get('returnTo') ?? '/';

  useEffect(() => {
    if (session.status !== 'anonymous' || authConfig.status !== 'success') return;
    if (authConfig.data.mode === 'setup') return;
    window.location.assign(loginUrl(returnTo));
  }, [session.status, authConfig.status, authConfig.data, returnTo]);

  if (session.status === 'authenticated') {
    return <Navigate to={returnTo} replace />;
  }

  return (
    <FullPage>
      <Spinner label="מעביר להתחברות" size={32} />
    </FullPage>
  );
}
