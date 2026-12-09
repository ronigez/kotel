import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  DEFAULT_VISIBILITY,
  BUG_STATUSES,
  BUG_STATUS_LABELS,
  INQUIRY_STATUS_LABELS,
  INQUIRY_STATUSES,
  INQUIRY_TYPES,
  INQUIRY_TYPE_LABELS,
  OWNER_BUG_STATUSES,
  inquiryInputSchema,
  type AdminCubeDto,
  type InquiryAdminUpdate,
  type InquiryDetailDto,
  type InquiryStatus,
  type InquiryType,
  type BugStatus,
  type AuditEntryDto,
  type AuditPageDto,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Field, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDateTime, formatRelative } from '../../lib/format.ts';
import { ME_QUERY_KEY, useMe } from '../auth/session.tsx';
import { ReportButton, Thread, UserChip } from '../comments/Thread.tsx';
import { ADMIN_CUBES_KEY } from '../admin/CubesAdminPage.tsx';
import { VerifyButton } from '../cubes/MyCubesPage.tsx';
import { ExposureButton } from '../cubes/parts.tsx';
import { useBugUpdate, useCubes, useMyCubes } from '../cubes/queries.ts';
import { InquiryBadges } from './InquiriesPage.tsx';

const TYPE_HINTS: Record<InquiryType, { title: string; body: string; note: string }> = {
  question: {
    title: 'מה השאלה?',
    body: 'מה ניסית לעשות, ואיפה נתקעת?',
    note: 'השאלה תהיה גלויה לכל המשתמשים עם הכינוי שלך, וכל אחד יוכל לענות.',
  },
  suggestion: {
    title: 'מה ההצעה?',
    body: 'מה כדאי לשנות ב-Flow, ולמה זה ישפר את העבודה?',
    note: 'ההצעה תהיה גלויה לכל המשתמשים עם הכינוי שלך, וכל אחד יוכל להגיב.',
  },
  bug: {
    title: 'מה התקלה?',
    body: 'מה עשית, מה ציפית שיקרה, ומה קרה בפועל?',
    note: 'הדיווח נשלח לצוות Flow ולבעלי הקובייה שבחרת, ובעלי הקובייה לא רואים מי דיווח. אם הדיווח ייחשף לכל המשתמשים, הוא יוצג בלי הכינוי שלך.',
  },
};

export function NewInquiryPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const requested = params.get('type');
  const [type, setType] = useState<InquiryType>((INQUIRY_TYPES as readonly string[]).includes(requested ?? '') ? (requested as InquiryType) : 'question');
  const [values, setValues] = useState({ title: '', body: '', cubeName: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const me = useMe();
  const cubes = useCubes();
  const mine = useMyCubes();
  // 0 פירושו קובייה שלא ברשימה, ואז כותבים את שמה.
  const [pickedCube, setPickedCube] = useState(Number(params.get('cube')) || 0);
  const cubeId = cubes.data?.some((cube) => cube.id === pickedCube) ? pickedCube : 0;
  const [expose, setExpose] = useState(false);
  const canExpose = type === 'bug' && (me.role === 'admin' || mine.data?.some((cube) => cube.id === cubeId) === true);

  const create = useMutation({
    mutationFn: (input: unknown) => api.post<{ id: number }>('/api/inquiries', input),
    onSuccess: (created) => {
      toast.success(DEFAULT_VISIBILITY[type] === 'private' && !(canExpose && expose) ? 'הדיווח נשלח לצוות Flow' : 'הפנייה פורסמה');
      void queryClient.invalidateQueries({ queryKey: ['inquiries'] });
      void queryClient.invalidateQueries({ queryKey: ['challenges'] });
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      void navigate(`/inquiries/${created.id}`, { replace: true });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields) setErrors(error.fields);
    },
  });

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = inquiryInputSchema.safeParse({
      type,
      ...values,
      cubeId: cubeId || null,
      ...(canExpose && expose ? { visibility: 'public' } : {}),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  };
  const set = (name: keyof typeof values, value: string): void => {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const hints = TYPE_HINTS[type];
  const generalError = create.error && !(create.error instanceof ApiError && create.error.fields) ? create.error.message : null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <h1 className="text-3xl font-extrabold">פנייה חדשה</h1>
      <form onSubmit={handleSubmit} noValidate className="stone-card flex flex-col gap-6 p-6">
        {generalError ? <Banner tone="error">{generalError}</Banner> : null}

        <fieldset>
          <legend className="mb-2 font-display font-semibold">סוג הפנייה</legend>
          <div className="flex flex-wrap gap-2">
            {INQUIRY_TYPES.map((option) => (
              <label
                key={option}
                className={`cursor-pointer rounded-lg border-2 px-4 py-2 font-display font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-(--focus) ${
                  type === option ? 'border-primary bg-primary-soft text-primary-strong' : 'border-line-strong hover:bg-surface-2'
                }`}
              >
                <input type="radio" name="type" className="sr-only" value={option} checked={type === option} onChange={() => setType(option)} />
                {INQUIRY_TYPE_LABELS[option]}
              </label>
            ))}
          </div>
        </fieldset>

        <Banner tone="info">
          <span className="font-normal">{hints.note}</span>
        </Banner>

        <Field id="inquiry-title" label="כותרת *" hint={hints.title} error={errors.title}>
          <input id="inquiry-title" className="field-input" maxLength={100} value={values.title} aria-invalid={errors.title ? true : undefined} onChange={(event) => set('title', event.target.value)} />
        </Field>
        {cubes.data && cubes.data.length > 0 ? (
          <Field id="inquiry-cube-id" label="על איזו קובייה?" error={errors.cubeId}>
            <select id="inquiry-cube-id" className="field-input" value={cubeId} onChange={(event) => setPickedCube(Number(event.target.value))}>
              <option value={0}>לא ברשימה, או לא קשור לקובייה</option>
              {cubes.data.map((cube) => (
                <option key={cube.id} value={cube.id}>
                  {cube.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {cubeId === 0 ? (
        <Field id="inquiry-cube" label="שם הקובייה" hint="רשות. שם הקובייה כפי שהוא מופיע ב-Flow." error={errors.cubeName}>
          <input id="inquiry-cube" className="field-input" maxLength={80} value={values.cubeName} onChange={(event) => set('cubeName', event.target.value)} />
        </Field>
        ) : null}
        <Field id="inquiry-body" label="פירוט *" hint={hints.body} error={errors.body}>
          <textarea id="inquiry-body" className="field-input" rows={6} maxLength={3000} value={values.body} aria-invalid={errors.body ? true : undefined} onChange={(event) => set('body', event.target.value)} />
        </Field>

        {canExpose ? (
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" className="h-5 w-5 accent-(--primary)" checked={expose} onChange={(event) => setExpose(event.target.checked)} />
            לחשוף את התקלה לכל המשתמשים כבר עכשיו
          </label>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary btn-lg" disabled={create.isPending}>
            {create.isPending ? <Spinner label="שולח" /> : null}
            {type === 'bug' ? 'שליחת הדיווח' : 'פרסום'}
          </button>
          <Link to="/inquiries" className="btn btn-ghost">
            ביטול
          </Link>
        </div>
      </form>
    </div>
  );
}

function AdminControls({ inquiry }: { inquiry: InquiryDetailDto }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (change: InquiryAdminUpdate) => api.patch<InquiryDetailDto>(`/api/admin/inquiries/${inquiry.id}`, change),
    onSuccess: () => {
      toast.success('הפנייה עודכנה');
      void queryClient.invalidateQueries({ queryKey: ['inquiries'] });
      void queryClient.invalidateQueries({ queryKey: ['bugs'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'bug-history', inquiry.id] });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <section className="stone-card flex flex-col gap-4 border-violet/40 p-5" aria-labelledby="inquiry-admin">
      <div>
        <p className="font-display text-sm font-semibold text-violet">ניהול</p>
        <h2 id="inquiry-admin" className="text-lg font-bold">
          טיפול בפנייה
        </h2>
        {inquiry.authorRealName ? <p className="text-ink-soft">נפתחה על ידי {inquiry.authorRealName}. גלוי רק למנהלים.</p> : null}
      </div>
      <Field id="inquiry-status" label="סטטוס">
        <select
          id="inquiry-status"
          className="field-input"
          value={inquiry.status}
          disabled={update.isPending}
          onChange={(event) => update.mutate({ status: event.target.value as InquiryStatus })}
        >
          {INQUIRY_STATUSES.map((status) => (
            <option key={status} value={status}>
              {INQUIRY_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm self-start"
          disabled={update.isPending}
          onClick={() => update.mutate({ visibility: inquiry.visibility === 'public' ? 'private' : 'public' })}
        >
          {inquiry.visibility === 'public' ? 'הפיכה לפרטית' : 'חשיפה לכל המשתמשים'}
        </button>
        <p className="text-sm text-ink-soft">
          {inquiry.visibility === 'public'
            ? 'כרגע כל המשתמשים רואים את הפנייה.'
            : 'כרגע רק הפותח ומנהלים רואים את הפנייה. בחשיפה, זהות המדווח על תקלה נשארת מוסתרת.'}
        </p>
      </div>
      {inquiry.type === 'bug' ? (
        <div className="flex flex-col gap-2">
          <Field id="bug-status" label="סטטוס תקלה">
            <select
              id="bug-status"
              className="field-input"
              value={inquiry.bugStatus ?? 'new'}
              disabled={update.isPending}
              onChange={(event) => update.mutate({ bugStatus: event.target.value as BugStatus })}
            >
              {BUG_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {BUG_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            className="btn btn-secondary btn-sm self-start"
            disabled={update.isPending}
            onClick={() => update.mutate({ bugVerified: !inquiry.bugVerified })}
          >
            {inquiry.bugVerified ? 'ביטול אישור התקלה' : 'אישור שזו תקלה אמיתית'}
          </button>
          <p className="text-sm text-ink-soft">האישור מזכה את המדווח בנקודות. ביטול האישור מוריד אותן.</p>
        </div>
      ) : null}
      <CubeAssignment inquiry={inquiry} onAssign={(cubeId) => update.mutate({ cubeId })} disabled={update.isPending} />
    </section>
  );
}

/** שיוך הפנייה לקובייה מהקטלוג, ותיוג של אחד מבעליה. */
function CubeAssignment({ inquiry, onAssign, disabled }: { inquiry: InquiryDetailDto; onAssign: (cubeId: number | null) => void; disabled: boolean }) {
  const toast = useToast();
  const query = useQuery({ queryKey: ADMIN_CUBES_KEY, queryFn: () => api.get<AdminCubeDto[]>('/api/admin/cubes') });
  const tag = useMutation({
    mutationFn: (userId: string) => api.post<void>(`/api/admin/inquiries/${inquiry.id}/tag`, { userId }),
    onSuccess: () => toast.success('בעל הקובייה קיבל התראה'),
    onError: (error) => toast.error(error.message),
  });
  const owners = query.data?.find((cube) => cube.id === inquiry.cubeId)?.owners ?? [];
  if (!query.data || query.data.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <Field id="inquiry-cube-link" label="שיוך לקובייה" hint={inquiry.cubeId === null && inquiry.cubeName ? `הפותח כתב: ${inquiry.cubeName}` : undefined}>
        <select id="inquiry-cube-link" className="field-input" value={inquiry.cubeId ?? ''} disabled={disabled} onChange={(event) => onAssign(event.target.value ? Number(event.target.value) : null)}>
          <option value="">לא משויכת</option>
          {query.data
            .filter((cube) => cube.isActive || cube.id === inquiry.cubeId)
            .map((cube) => (
              <option key={cube.id} value={cube.id}>
                {cube.name}
              </option>
            ))}
        </select>
      </Field>
      {inquiry.type === 'bug' && owners.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="font-display font-semibold">תיוג בעל קובייה</p>
          <div className="flex flex-wrap gap-2">
            {owners.map((owner) => (
              <button key={owner.id} type="button" className="btn btn-secondary btn-sm" disabled={tag.isPending} aria-label={`תיוג ${owner.realName}`} onClick={() => tag.mutate(owner.id)}>
                @{owner.realName}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** הפעולות של בעל קובייה על תקלה בקובייה שלו. */
function OwnerControls({ inquiry }: { inquiry: InquiryDetailDto }) {
  const update = useBugUpdate();
  const status = inquiry.bugStatus ?? 'new';
  const editable = (OWNER_BUG_STATUSES as readonly string[]).includes(status);
  return (
    <section className="stone-card flex flex-col gap-4 border-primary/40 p-5" aria-labelledby="owner-controls">
      <div>
        <p className="font-display text-sm font-semibold text-primary">בעל הקובייה</p>
        <h2 id="owner-controls" className="text-lg font-bold">
          טיפול בתקלה
        </h2>
      </div>
      <ExposureButton id={inquiry.id} visibility={inquiry.visibility} />
      <p className="text-sm text-ink-soft">
        {inquiry.visibility === 'public' ? 'כרגע כל המשתמשים רואים את התקלה.' : 'כרגע רק הפותח, בעלי הקובייה ומנהלים רואים את התקלה.'}
      </p>
      {status !== 'closed' ? (
        <Field id="owner-bug-status" label="סטטוס תקלה" hint="אחרי פתרון בוחרים ״ממתינה לאימות״, ואחרי בדיקה מאמתים שהתקלה נפתרה. גם מי שפתח אותה יכול לאמת.">
          <select id="owner-bug-status" className="field-input" value={status} disabled={update.isPending} onChange={(event) => update.mutate({ id: inquiry.id, change: { bugStatus: event.target.value as (typeof OWNER_BUG_STATUSES)[number] } })}>
            {editable ? null : (
              <option value={status} disabled>
                {BUG_STATUS_LABELS[status]}
              </option>
            )}
            {OWNER_BUG_STATUSES.map((value) => (
              <option key={value} value={value}>
                {BUG_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
    </section>
  );
}

const VERIFIER_LABELS = { opener: 'מי שפתח אותה', cube_owner: 'בעל הקובייה', admin: 'צוות Flow' } as const;

/** אימות שהתקלה נפתרה: פתוח למי שפתח אותה, לבעלי הקובייה ולמנהלים. */
function ResolutionPanel({ inquiry }: { inquiry: InquiryDetailDto }) {
  if (inquiry.resolutionVerifiedAt) {
    return (
      <Banner tone="success">
        פתרון התקלה אומת על ידי {VERIFIER_LABELS[inquiry.resolutionVerifiedBy ?? 'admin']}, {formatDateTime(inquiry.resolutionVerifiedAt)}
      </Banner>
    );
  }
  if (inquiry.canVerifyResolution) {
    return (
      <Banner tone="info">
        <div className="flex flex-col items-start gap-2">
          <p>{inquiry.isMine ? 'התקלה שפתחת סומנה כפתורה. אפשר לאמת שהיא באמת נפתרה, ואם לא, לכתוב בדיון.' : 'התקלה ממתינה לאימות. אפשר לבדוק שהיא באמת נפתרה ולאמת.'}</p>
          <VerifyButton id={inquiry.id} />
        </div>
      </Banner>
    );
  }
  return inquiry.bugStatus === 'awaiting_verification' ? <Banner tone="info">התקלה ממתינה לאימות של מי שפתח אותה או של בעל הקובייה.</Banner> : null;
}

function describeBugChange(entry: AuditEntryDto): string {
  if (entry.action === 'inquiry.resolution_verified') return 'פתרון התקלה אומת';
  if (entry.action === 'inquiry.owner_tagged') return 'בעל קובייה תויג בתקלה';
  const details = entry.details;
  if (!details) return 'עדכון תקלה';
  const changes: string[] = [];
  if (details.visibility === 'public') changes.push('נחשפה לכלל המשתמשים');
  else if (details.visibility === 'private') changes.push('הפכה לפרטית');
  if (typeof details.bugStatus === 'string' && details.bugStatus in BUG_STATUS_LABELS) {
    changes.push(`סטטוס: ${BUG_STATUS_LABELS[details.bugStatus as BugStatus]}`);
  }
  if (typeof details.status === 'string' && details.status in INQUIRY_STATUS_LABELS) {
    changes.push(`סטטוס הדיון: ${INQUIRY_STATUS_LABELS[details.status as InquiryStatus]}`);
  }
  if (typeof details.bugVerified === 'boolean') changes.push(details.bugVerified ? 'התקלה אומתה' : 'אימות התקלה בוטל');
  return changes.join(' · ') || 'עדכון תקלה';
}

function BugHistory({ inquiry }: { inquiry: InquiryDetailDto }) {
  const params = new URLSearchParams({ targetType: 'inquiry', targetId: String(inquiry.id), limit: '50' });
  const query = useInfiniteQuery({
    queryKey: ['admin', 'bug-history', inquiry.id],
    queryFn: ({ pageParam }) => {
      const pageParams = new URLSearchParams(params);
      if (pageParam) pageParams.set('before', pageParam);
      return api.get<AuditPageDto>(`/api/admin/audit?${pageParams.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
  const entries = query.data?.pages.flatMap((page) => page.items).reverse() ?? [];

  return (
    <section className="stone-card flex flex-col gap-3 p-5" aria-labelledby="bug-history-title">
      <h2 id="bug-history-title" className="text-lg font-bold">היסטוריית התקלה</h2>
      {query.isPending ? <Spinner label="טוען היסטוריה" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.isSuccess ? (
        <ol className="flex flex-col gap-3">
          <li className="border-s-2 border-line-strong ps-3">
            <p className="font-semibold">התקלה נפתחה</p>
            <p className="text-sm text-ink-soft">
              {inquiry.authorRealName ?? 'משתמש'} · {formatDateTime(inquiry.createdAt)}
            </p>
          </li>
          {entries.map((entry) => (
            <li key={entry.id} className="border-s-2 border-line-strong ps-3">
              <p className="font-semibold">{describeBugChange(entry)}</p>
              <p className="text-sm text-ink-soft">
                {entry.actorRealName ?? 'לא מזוהה'} · {formatDateTime(entry.at)}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {query.hasNextPage ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm self-start"
          onClick={() => void query.fetchNextPage()}
          disabled={query.isFetchingNextPage}
        >
          {query.isFetchingNextPage ? <Spinner /> : null}
          טעינת שינויים קודמים
        </button>
      ) : null}
    </section>
  );
}

export function InquiryPage() {
  const id = Number(useParams().id);
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['inquiries', 'detail', id],
    queryFn: () => api.get<InquiryDetailDto>(`/api/inquiries/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
  const remove = useMutation({
    mutationFn: () => api.delete<void>(`/api/inquiries/${id}`),
    onSuccess: () => {
      toast.success('הפנייה נמחקה');
      void queryClient.invalidateQueries({ queryKey: ['inquiries'] });
      void navigate('/inquiries', { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });
  const [confirming, setConfirming] = useState(false);

  if (!Number.isInteger(id) || id <= 0) return <Navigate to="/inquiries" replace />;
  if (query.isPending) return <Spinner label="טוען את הפנייה" />;
  if (query.isError) {
    return query.error instanceof ApiError && query.error.status === 404 ? (
      <EmptyState
        title="הפנייה לא נמצאה"
        action={
          <Link to="/inquiries" className="btn btn-secondary btn-sm mt-2">
            לכל הפניות
          </Link>
        }
      >
        ייתכן שהיא נמחקה, או שהיא פרטית.
      </EmptyState>
    ) : (
      <Banner tone="error">{query.error.message}</Banner>
    );
  }
  const inquiry = query.data;
  const backTo = me.role === 'admin' && inquiry.type === 'bug' ? '/admin/bugs' : '/inquiries';
  const backLabel = me.role === 'admin' && inquiry.type === 'bug' ? 'חזרה למאגר התקלות' : 'לכל הפניות';

  return (
    <div className="flex flex-col gap-6">
      <Link to={backTo} className="self-start font-semibold text-primary hover:underline">
        ← {backLabel}
      </Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <article className="stone-card flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center gap-1.5">
              <InquiryBadges inquiry={inquiry} />
            </div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">{inquiry.title}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-soft">
              {inquiry.author ? <UserChip user={inquiry.author} size={28} /> : <span>{inquiry.isMine ? 'פנייה שלי' : 'מדווח אנונימי'}</span>}
              <time dateTime={inquiry.createdAt}>נפתחה {formatRelative(inquiry.createdAt)}</time>
              {inquiry.cubeId !== null ? (
                <Link to={`/cubes/${inquiry.cubeId}`} className="font-semibold text-primary hover:underline">
                  קובייה: {inquiry.cubeName}
                </Link>
              ) : inquiry.cubeName ? (
                <span>קובייה: {inquiry.cubeName}</span>
              ) : null}
            </div>
            <p className="max-w-[70ch] whitespace-pre-wrap break-words">{inquiry.body}</p>
            <footer className="flex flex-wrap items-start gap-3 border-t border-line pt-3">
              {inquiry.canDelete ? (
                confirming ? (
                  <span className="flex flex-wrap items-center gap-2 rounded-lg bg-coral-soft p-2 font-semibold" role="alertdialog" aria-label="אישור מחיקה">
                    למחוק את הפנייה? אי אפשר לשחזר.
                    <button type="button" className="btn btn-sm bg-coral text-white" disabled={remove.isPending} onClick={() => remove.mutate()}>
                      כן, למחוק
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming(false)}>
                      ביטול
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm text-coral" onClick={() => setConfirming(true)}>
                    מחיקת הפנייה
                  </button>
                )
              ) : null}
              {inquiry.isMine ? null : (
                <span className="ms-auto">
                  <ReportButton targetType="inquiry" targetId={inquiry.id} />
                </span>
              )}
            </footer>
          </article>
          {inquiry.type === 'bug' ? <ResolutionPanel inquiry={inquiry} /> : null}
          <Thread targetType="inquiry" targetId={inquiry.id} canComment={inquiry.canComment} />
        </div>
        <aside className="flex min-w-0 flex-col gap-6">
          {me.role === 'admin' ? (
            <>
              <AdminControls inquiry={inquiry} />
              {inquiry.type === 'bug' ? <BugHistory inquiry={inquiry} /> : null}
            </>
          ) : inquiry.canManageBug ? (
            <OwnerControls inquiry={inquiry} />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
