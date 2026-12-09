import { Link, createBrowserRouter, useRouteError } from 'react-router';
import { EmptyState, FullPage } from '../components/ui.tsx';
import { AdminLayout } from '../features/admin/AdminLayout.tsx';
import { CubesAdminPage } from '../features/admin/CubesAdminPage.tsx';
import { CubePage, CubesPage } from '../features/cubes/CubePages.tsx';
import { MyCubesPage } from '../features/cubes/MyCubesPage.tsx';
import { BugsAdminPage } from '../features/admin/BugsAdminPage.tsx';
import { QuestionsAdminPage } from '../features/admin/QuestionsAdminPage.tsx';
import { AuditLogPage } from '../features/admin/AuditLogPage.tsx';
import { GamificationAdminPage, UpdatesAdminPage } from '../features/admin/ContentAdminPages.tsx';
import { HomeSettingsPage, ReportsPage, StatsPage, UsersPage } from '../features/admin/OverviewPages.tsx';
import { DevLoginPage } from '../features/auth/DevLoginPage.tsx';
import { LoginPage } from '../features/auth/LoginPage.tsx';
import { HomePage } from '../features/home/HomePage.tsx';
import { OnboardingPage } from '../features/profile/OnboardingPage.tsx';
import { ProfilePage } from '../features/profile/ProfilePage.tsx';
import { NotificationsPage } from '../features/community/community.tsx';
import { PublicProfilePage } from '../features/community/gamification.tsx';
import { InquiriesPage } from '../features/inquiries/InquiriesPage.tsx';
import { BugsPage } from '../features/bugs/BugsPage.tsx';
import { InquiryPage, NewInquiryPage } from '../features/inquiries/InquiryPages.tsx';
import { UpdatesPage } from '../features/updates/UpdatesPage.tsx';
import { EditRequestPage, NewRequestPage } from '../features/requests/RequestEditorPages.tsx';
import { RequestPage } from '../features/requests/RequestPage.tsx';
import { RequestsPage } from '../features/requests/RequestsPage.tsx';
import { AppShell } from '../layout/AppShell.tsx';
import { RequireAdmin, RequireAuth } from './guards.tsx';

function NotFoundPage() {
  return (
    <EmptyState
      title="העמוד לא נמצא"
      action={
        <Link to="/" className="btn btn-secondary btn-sm mt-2">
          חזרה לעמוד הבית
        </Link>
      }
    >
      ייתכן שהקישור ישן או שהכתובת הוקלדה בטעות.
    </EmptyState>
  );
}

function RouteErrorPage() {
  const error = useRouteError();
  console.error(error);
  return (
    <FullPage>
      <EmptyState
        title="משהו השתבש בהצגת העמוד"
        action={
          <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => window.location.assign('/')}>
            טעינה מחדש
          </button>
        }
      >
        אפשר לטעון מחדש. אם זה חוזר, דווחו לצוות Flow.
      </EmptyState>
    </FullPage>
  );
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/dev-login', element: <DevLoginPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/welcome', element: <OnboardingPage /> },
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <HomePage /> },
              { path: '/profile', element: <ProfilePage /> },
              { path: '/notifications', element: <NotificationsPage /> },
              { path: '/requests', element: <RequestsPage /> },
              { path: '/requests/new', element: <NewRequestPage /> },
              { path: '/requests/:id', element: <RequestPage /> },
              { path: '/requests/:id/edit', element: <EditRequestPage /> },
              { path: '/inquiries', element: <InquiriesPage /> },
              { path: '/cubes', element: <CubesPage /> },
              { path: '/cubes/:id', element: <CubePage /> },
              { path: '/my-cubes', element: <MyCubesPage /> },
              { path: '/bugs', element: <BugsPage /> },
              { path: '/inquiries/new', element: <NewInquiryPage /> },
              { path: '/inquiries/:id', element: <InquiryPage /> },
              { path: '/updates', element: <UpdatesPage /> },
              { path: '/users/:id', element: <PublicProfilePage /> },
              {
                element: <RequireAdmin />,
                children: [
                  {
                    element: <AdminLayout />,
                    children: [
                      { path: '/admin', element: <StatsPage /> },
                      { path: '/admin/reports', element: <ReportsPage /> },
                      { path: '/admin/questions', element: <QuestionsAdminPage /> },
                      { path: '/admin/bugs', element: <BugsAdminPage /> },
                      { path: '/admin/cubes', element: <CubesAdminPage /> },
                      { path: '/admin/users', element: <UsersPage /> },
                      { path: '/admin/updates', element: <UpdatesAdminPage /> },
                      { path: '/admin/gamification', element: <GamificationAdminPage /> },
                      { path: '/admin/home', element: <HomeSettingsPage /> },
                      { path: '/admin/audit', element: <AuditLogPage /> },
                    ],
                  },
                ],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
