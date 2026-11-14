/**
 * בניית מבנה הכותל: נדבכים של אבנים ברוחב משתנה.
 * הלוגיקה מופרדת מהרכיב כדי שאפשר יהיה לבדוק אותה בלי דפדפן.
 */

export interface Stone {
  /** רוחב יחסי בתוך הנדבך. */
  width: number;
  /** סטייה קטנה בבהירות, כדי שלא כל האבנים ייראו זהות. */
  lightnessDelta: number;
  /** זווית הנפילה ההתחלתית, במעלות. */
  rotation: number;
  /** מתי האבן מתחילה ליפול, בשניות. */
  delay: number;
  pits: [number, number, number, number];
}

export interface Course {
  /** גובה יחסי של הנדבך. הנדבכים התחתונים גבוהים יותר. */
  heightRatio: number;
  stones: Stone[];
}

export interface WallLayout {
  courses: Course[];
  /** כמה זמן עד שהאבן האחרונה נוחתת, בשניות. */
  buildDuration: number;
}

const DROP_DURATION = 0.9;
const COURSE_STAGGER = 0.2;
const STONE_STAGGER = 0.05;

/** מחולל מספרים אקראיים עם זרע, כדי שאותו זרע ייצור תמיד את אותו קיר. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildWall(options: { courses: number; unitsPerCourse: number; seed: number }): WallLayout {
  const random = createRandom(options.seed);
  const between = (min: number, max: number): number => min + random() * (max - min);
  const courses: Course[] = [];
  let lastDelay = 0;

  for (let index = 0; index < options.courses; index += 1) {
    // index 0 הוא הנדבך העליון. הבנייה מתחילה מלמטה, ולכן ההשהיה נקבעת לפי המרחק מהתחתית.
    const fromBottom = options.courses - 1 - index;
    const tier = fromBottom < 3 ? 'base' : fromBottom < 6 ? 'middle' : 'top';
    const sizes = tier === 'base' ? [5, 6, 7, 8] : tier === 'middle' ? [4, 5, 6] : [3, 4, 5];
    const heightRatio = tier === 'base' ? 1.45 : tier === 'middle' ? 1.1 : 0.85;

    const stones: Stone[] = [];
    let used = 0;
    while (used < options.unitsPerCourse) {
      let width = sizes[Math.floor(random() * sizes.length)]!;
      // אבן אחרונה צרה מדי נראית כמו טעות, ולכן היא נבלעת באבן שלפניה.
      if (options.unitsPerCourse - used - width < 3) {
        width = options.unitsPerCourse - used;
      }
      used += width;
      const delay = fromBottom * COURSE_STAGGER + stones.length * STONE_STAGGER + between(0, 0.12);
      lastDelay = Math.max(lastDelay, delay);
      stones.push({
        width,
        lightnessDelta: between(-6, 6),
        rotation: between(-8, 8),
        delay,
        pits: [between(10, 90), between(15, 85), between(10, 90), between(15, 85)],
      });
    }
    courses.push({ heightRatio, stones });
  }

  return { courses, buildDuration: lastDelay + DROP_DURATION };
}
