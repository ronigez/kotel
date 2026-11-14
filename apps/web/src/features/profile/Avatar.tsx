import type { AvatarKey } from '@kotel/shared';

/**
 * האווטארים של הכותל: אבנים קטנות עם פרצוף, בצבעי הקוביות של Flow.
 * הם מצוירים כאן ב-SVG לפי מפתח, ולכן אין קובצי תמונה ואין העלאות של משתמשים.
 */

type Eyes = 'dots' | 'wide' | 'wink' | 'calm' | 'glasses';
type Mouth = 'smile' | 'grin' | 'flat' | 'round' | 'smirk';

interface AvatarSpec {
  label: string;
  fill: string;
  shade: string;
  light: string;
  corner: number;
  eyes: Eyes;
  mouth: Mouth;
}

const FACE = '#2a2622';

export const AVATARS: Record<AvatarKey, AvatarSpec> = {
  'stone-01': { label: 'אבן ירושלמית מחייכת', fill: '#d8cdb0', shade: '#b9ac8b', light: '#ece4cf', corner: 10, eyes: 'dots', mouth: 'smile' },
  'stone-02': { label: 'קובייה זהובה עם חיוך רחב', fill: '#e9b949', shade: '#c4932a', light: '#f6d98a', corner: 6, eyes: 'wide', mouth: 'grin' },
  'stone-03': { label: 'קובייה כחולה קורצת', fill: '#5aa5dc', shade: '#3a80b6', light: '#9ccbee', corner: 6, eyes: 'wink', mouth: 'smirk' },
  'stone-04': { label: 'אבן ירוקה רגועה', fill: '#6bb585', shade: '#488f62', light: '#a6d8b6', corner: 16, eyes: 'calm', mouth: 'smile' },
  'stone-05': { label: 'קובייה אדומה מופתעת', fill: '#e77b6e', shade: '#c2564a', light: '#f3aea6', corner: 6, eyes: 'wide', mouth: 'round' },
  'stone-06': { label: 'אבן סגולה עם משקפיים', fill: '#9a84d8', shade: '#7560b5', light: '#c5b8ec', corner: 12, eyes: 'glasses', mouth: 'smile' },
  'stone-07': { label: 'אבן אפורה רצינית', fill: '#a9aeb2', shade: '#838a8f', light: '#ced2d5', corner: 8, eyes: 'dots', mouth: 'flat' },
  'stone-08': { label: 'קובייה טורקיז עם משקפיים', fill: '#4fb3b0', shade: '#2f8d8a', light: '#93d6d3', corner: 6, eyes: 'glasses', mouth: 'grin' },
  'stone-09': { label: 'אבן חמרה קורצת', fill: '#d99a5b', shade: '#b3763b', light: '#edc497', corner: 14, eyes: 'wink', mouth: 'grin' },
  'stone-10': { label: 'אבן ורודה רגועה', fill: '#e592b4', shade: '#c06a8e', light: '#f3bfd3', corner: 18, eyes: 'calm', mouth: 'smirk' },
  'stone-11': { label: 'קובייה כהה עם חיוך', fill: '#5c6b78', shade: '#40505c', light: '#8b99a5', corner: 6, eyes: 'wide', mouth: 'smile' },
  'stone-12': { label: 'אבן צהבהבה מופתעת', fill: '#dcd36a', shade: '#b5ab42', light: '#ede8a6', corner: 12, eyes: 'dots', mouth: 'round' },
};

function EyesShape({ kind }: { kind: Eyes }) {
  switch (kind) {
    case 'dots':
      return (
        <>
          <circle cx="23" cy="29" r="3.2" fill={FACE} />
          <circle cx="41" cy="29" r="3.2" fill={FACE} />
        </>
      );
    case 'wide':
      return (
        <>
          <circle cx="23" cy="28" r="5.5" fill="#fff" />
          <circle cx="41" cy="28" r="5.5" fill="#fff" />
          <circle cx="24" cy="29" r="2.6" fill={FACE} />
          <circle cx="42" cy="29" r="2.6" fill={FACE} />
        </>
      );
    case 'wink':
      return (
        <>
          <circle cx="23" cy="29" r="3.2" fill={FACE} />
          <path d="M36.5 29.5q4.5-4 9 0" fill="none" stroke={FACE} strokeWidth="2.6" strokeLinecap="round" />
        </>
      );
    case 'calm':
      return (
        <>
          <path d="M18.5 28q4.5 4 9 0" fill="none" stroke={FACE} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M36.5 28q4.5 4 9 0" fill="none" stroke={FACE} strokeWidth="2.6" strokeLinecap="round" />
        </>
      );
    case 'glasses':
      return (
        <>
          <circle cx="23" cy="28.5" r="6.5" fill="#fff" fillOpacity="0.55" stroke={FACE} strokeWidth="2.2" />
          <circle cx="41" cy="28.5" r="6.5" fill="#fff" fillOpacity="0.55" stroke={FACE} strokeWidth="2.2" />
          <path d="M29.5 28.5h5" stroke={FACE} strokeWidth="2.2" />
          <circle cx="23" cy="29" r="2.2" fill={FACE} />
          <circle cx="41" cy="29" r="2.2" fill={FACE} />
        </>
      );
  }
}

function MouthShape({ kind }: { kind: Mouth }) {
  switch (kind) {
    case 'smile':
      return <path d="M24 40q8 7 16 0" fill="none" stroke={FACE} strokeWidth="2.8" strokeLinecap="round" />;
    case 'grin':
      return <path d="M23 39h18q-1.5 9-9 9t-9-9z" fill={FACE} />;
    case 'flat':
      return <path d="M25 42h14" stroke={FACE} strokeWidth="2.8" strokeLinecap="round" />;
    case 'round':
      return <ellipse cx="32" cy="43" rx="4" ry="5" fill={FACE} />;
    case 'smirk':
      return <path d="M26 42q7 4 14-2" fill="none" stroke={FACE} strokeWidth="2.8" strokeLinecap="round" />;
  }
}

export function Avatar({
  avatarKey,
  size = 48,
  decorative = false,
}: {
  avatarKey: AvatarKey | null;
  size?: number;
  /** כשהכינוי מופיע לצד האווטאר, קורא מסך לא צריך לשמוע גם את תיאור הציור. */
  decorative?: boolean;
}) {
  const spec = AVATARS[avatarKey ?? 'stone-01'];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : spec.label}
      aria-hidden={decorative ? true : undefined}
      className="shrink-0"
    >
      <rect x="4" y="6" width="56" height="54" rx={spec.corner} fill={spec.shade} />
      <rect x="4" y="4" width="56" height="52" rx={spec.corner} fill={spec.fill} />
      {/* השפה המסותתת: מסגרת פנימית בהירה, כמו באבני הכותל. */}
      <rect
        x="8.5"
        y="8.5"
        width="47"
        height="43"
        rx={Math.max(spec.corner - 4, 2)}
        fill="none"
        stroke={spec.light}
        strokeWidth="2"
        strokeOpacity="0.8"
      />
      <EyesShape kind={spec.eyes} />
      <MouthShape kind={spec.mouth} />
    </svg>
  );
}
