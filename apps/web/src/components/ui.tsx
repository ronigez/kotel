import type { ReactNode } from 'react';

/** רכיבי ממשק בסיסיים שחוזרים בכל המסכים. */

export function Spinner({ label = 'טוען', size = 20 }: { label?: string; size?: number }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-ink-soft">
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="animate-[spin_0.8s_linear_infinite]"
      >
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

type BannerTone = 'info' | 'success' | 'warning' | 'error';

const BANNER_STYLES: Record<BannerTone, string> = {
  info: 'bg-sky-soft text-sky border-sky/30',
  success: 'bg-leaf-soft text-leaf border-leaf/30',
  warning: 'bg-gold-soft text-gold border-gold/30',
  error: 'bg-coral-soft text-coral border-coral/30',
};

const BANNER_ICONS: Record<BannerTone, string> = {
  info: 'M12 8h.01M11 12h1v5h1',
  success: 'M7 12.5l3.2 3.2L17 9',
  warning: 'M12 8v5m0 3.5h.01',
  error: 'M9 9l6 6m0-6l-6 6',
};

/** הודעה קבועה בתוך המסך. הצבע מלווה תמיד באייקון, כדי שהמשמעות לא תלויה בצבע בלבד. */
export function Banner({ tone, children }: { tone: BannerTone; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 font-semibold ${BANNER_STYLES[tone]}`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 shrink-0">
        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d={BANNER_ICONS[tone]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div className="min-w-0 text-ink">{children}</div>
    </div>
  );
}

/** מצב ריק: מסביר מה יופיע כאן, במקום להשאיר אזור חלול. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-8 text-center">
      <svg width="44" height="30" viewBox="0 0 44 30" aria-hidden="true" className="text-line-strong">
        <rect x="1" y="1" width="19" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <rect x="24" y="1" width="19" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
        <rect x="1" y="17" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
        <rect x="17" y="17" width="26" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      <p className="font-display font-semibold">{title}</p>
      {children ? <p className="max-w-[46ch] text-ink-soft">{children}</p> : null}
      {action}
    </div>
  );
}

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-display font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="font-semibold text-coral">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-ink-soft">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SoonChip() {
  return (
    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-soft">בקרוב</span>
  );
}

/** מסך מלא עם הודעה אחת, למשל בזמן טעינה או כששרת לא זמין. */
export function FullPage({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh place-items-center px-4 py-10">{children}</div>;
}
