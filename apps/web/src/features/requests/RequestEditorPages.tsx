import { Navigate, useNavigate, useParams } from 'react-router';
import { useToast } from '../../components/toast.tsx';
import { Banner, Spinner } from '../../components/ui.tsx';
import { RequestForm } from './RequestForm.tsx';
import { useCreateRequest, useRequest, useUpdateRequest } from './queries.ts';

export function NewRequestPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const create = useCreateRequest();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">בקשה לקובייה חדשה</h1>
        <p className="mt-1 max-w-[60ch] text-ink-soft">
          הבקשה תוצג לכל המשתמשים בלי השם שלך. רק צוות Flow רואה מי הגיש אותה.
        </p>
      </div>
      <div className="stone-card p-6">
        <RequestForm
          submitLabel="הגשת הבקשה"
          cancelTo="/requests"
          suggestSimilar
          isPending={create.isPending}
          error={create.error}
          onSubmit={(input) =>
            create.mutate(input, {
              onSuccess: (created) => {
                toast.success(
                  created.pointsAwarded > 0 ? `הבקשה הוגשה. קיבלת ${created.pointsAwarded} נקודות` : 'הבקשה הוגשה',
                );
                void navigate(`/requests/${created.id}`, { replace: true });
              },
            })
          }
        />
      </div>
    </div>
  );
}

export function EditRequestPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const request = useRequest(id);
  const update = useUpdateRequest(id);

  if (request.isPending) return <Spinner label="טוען את הבקשה" />;
  if (request.isError) return <Banner tone="error">{request.error.message}</Banner>;
  if (!request.data.canEdit) return <Navigate to={`/requests/${id}`} replace />;

  const { title, description, need, importance, benefit, extra } = request.data;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <h1 className="text-3xl font-extrabold">עריכת בקשה {id}</h1>
      <div className="stone-card p-6">
        <RequestForm
          initial={{ title, description, need, importance, benefit, extra }}
          submitLabel="שמירת השינויים"
          cancelTo={`/requests/${id}`}
          isPending={update.isPending}
          error={update.error}
          onSubmit={(input) =>
            update.mutate(input, {
              onSuccess: () => {
                toast.success('השינויים נשמרו');
                void navigate(`/requests/${id}`, { replace: true });
              },
            })
          }
        />
      </div>
    </div>
  );
}
