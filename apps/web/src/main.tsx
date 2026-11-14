import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { router } from './app/router.tsx';
import { ToastProvider } from './components/toast.tsx';
import { ME_QUERY_KEY, markSessionExpired } from './features/auth/session.tsx';
import { ApiError, setCsrfToken } from './lib/api.ts';
import './index.css';

/**
 * כשבקשה כלשהי מחזירה 401, ההתחברות פגה באמצע העבודה. מנקים את פרטי המשתמש,
 * ושומר הניווט מעביר למסך הכניסה עם הודעה מתאימה.
 */
function handleAuthLoss(error: unknown): void {
  if (error instanceof ApiError && error.isUnauthenticated) {
    setCsrfToken(null);
    markSessionExpired();
    queryClient.setQueryData(ME_QUERY_KEY, null);
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.queryKey[0] !== ME_QUERY_KEY[0]) handleAuthLoss(error);
    },
  }),
  mutationCache: new MutationCache({ onError: handleAuthLoss }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
