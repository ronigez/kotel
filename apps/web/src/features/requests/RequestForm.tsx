import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { REQUEST_LIMITS, requestInputSchema, type RequestInput } from '@kotel/shared';
import { Banner, Field, Spinner } from '../../components/ui.tsx';
import { ApiError } from '../../lib/api.ts';
import { useDebounced } from '../../lib/format.ts';
import { StatusBadge } from './parts.tsx';
import { useSimilarRequests } from './queries.ts';

type FieldName = keyof RequestInput;

interface FieldSpec {
  name: FieldName;
  label: string;
  hint: string;
  required: boolean;
  rows: number;
  maxLength: number;
}

const FIELDS: FieldSpec[] = [
  { name: 'title', label: 'שם הקובייה', hint: 'שם קצר שמתאר מה הקובייה עושה.', required: true, rows: 1, maxLength: REQUEST_LIMITS.title.max },
  { name: 'description', label: 'תיאור קצר', hint: 'מה הקובייה מקבלת ומה היא מחזירה, במשפט או שניים.', required: true, rows: 2, maxLength: REQUEST_LIMITS.description.max },
  { name: 'need', label: 'מה הצורך?', hint: 'איזו בעיה הקובייה תפתור? מה עושים היום בלעדיה? זה השדה שהכי עוזר לצוות להבין את הבקשה.', required: true, rows: 4, maxLength: REQUEST_LIMITS.need.max },
  { name: 'importance', label: 'למה זה חשוב לך?', hint: 'רשות.', required: false, rows: 3, maxLength: REQUEST_LIMITS.optional.max },
  { name: 'benefit', label: 'איך זה יעזור למשתמשים אחרים?', hint: 'רשות.', required: false, rows: 3, maxLength: REQUEST_LIMITS.optional.max },
  { name: 'extra', label: 'מידע נוסף', hint: 'רשות. למשל דוגמה לשימוש.', required: false, rows: 3, maxLength: REQUEST_LIMITS.optional.max },
];

const EMPTY: RequestInput = { title: '', description: '', need: '', importance: '', benefit: '', extra: '' };

interface RequestFormProps {
  initial?: RequestInput;
  submitLabel: string;
  cancelTo: string;
  isPending: boolean;
  error: Error | null;
  /** בהגשה חדשה מוצגות בקשות דומות. בעריכה אין בכך צורך. */
  suggestSimilar?: boolean;
  onSubmit: (input: RequestInput) => void;
}

/** טופס הבקשה. משמש גם להגשה חדשה וגם לעריכה. */
export function RequestForm({ initial, submitLabel, cancelTo, isPending, error, suggestSimilar = false, onSubmit }: RequestFormProps) {
  const [values, setValues] = useState<RequestInput>(initial ?? EMPTY);
  const [localErrors, setLocalErrors] = useState<Partial<Record<FieldName, string>>>({});
  const debouncedTitle = useDebounced(values.title, 400);
  const similar = useSimilarRequests(suggestSimilar ? debouncedTitle : '');

  const serverFields = error instanceof ApiError ? error.fields : undefined;
  const errorFor = (name: FieldName): string | undefined => localErrors[name] ?? serverFields?.[name];
  const generalError = error && !serverFields ? error.message : null;

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = requestInputSchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const name = issue.path[0] as FieldName;
        next[name] ??= issue.message;
      }
      setLocalErrors(next);
      const firstInvalid = FIELDS.find((field) => next[field.name]);
      if (firstInvalid) document.getElementById(`request-${firstInvalid.name}`)?.focus();
      return;
    }
    setLocalErrors({});
    onSubmit(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {generalError ? <Banner tone="error">{generalError}</Banner> : null}

      {FIELDS.map((field) => {
        const id = `request-${field.name}`;
        const fieldError = errorFor(field.name);
        const shared = {
          id,
          name: field.name,
          className: 'field-input',
          value: values[field.name],
          maxLength: field.maxLength,
          required: field.required,
          'aria-invalid': fieldError ? true : undefined,
          'aria-describedby': fieldError ? `${id}-error` : `${id}-hint`,
        };
        const update = (value: string): void => {
          setValues((current) => ({ ...current, [field.name]: value }));
          if (localErrors[field.name]) setLocalErrors((current) => ({ ...current, [field.name]: undefined }));
        };
        return (
          <div key={field.name} className="flex flex-col gap-3">
            <Field id={id} label={field.required ? `${field.label} *` : field.label} hint={field.hint} error={fieldError}>
              {field.rows === 1 ? (
                <input {...shared} autoComplete="off" onChange={(event) => update(event.target.value)} />
              ) : (
                <textarea {...shared} rows={field.rows} onChange={(event) => update(event.target.value)} />
              )}
            </Field>

            {field.name === 'title' && similar.data && similar.data.length > 0 ? (
              <div className="rounded-lg border border-gold/40 bg-gold-soft p-4" role="status">
                <p className="font-display font-semibold">אולי כבר ביקשו את זה?</p>
                <p className="mb-3 text-ink-soft">
                  אם אחת מהבקשות האלה מתאימה, עדיף להצביע עליה. הצבעות על בקשה אחת משפיעות יותר מכמה בקשות דומות.
                </p>
                <ul className="flex flex-col gap-2">
                  {similar.data.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link to={`/requests/${item.id}`} className="font-semibold text-primary-strong underline">
                        {item.title}
                      </Link>
                      <StatusBadge status={item.status} />
                      <span className="text-sm text-ink-soft tabular-nums">{item.voteCount} הצבעות</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary btn-lg" disabled={isPending}>
          {isPending ? <Spinner label="שולח" /> : null}
          {submitLabel}
        </button>
        <Link to={cancelTo} className="btn btn-ghost">
          ביטול
        </Link>
      </div>
    </form>
  );
}
