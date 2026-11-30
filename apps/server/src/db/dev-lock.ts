import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * נעילה לבסיס הנתונים המקומי של הפיתוח (PGlite).
 *
 * PGlite מיועד לתהליך אחד. שני שרתים שפותחים את אותה תיקייה יחד, למשל
 * `npm run dev` בשני טרמינלים, פוגמים בנתונים. הנעילה גורמת לשרת השני להיעצר
 * עם הודעה ברורה לפני שהוא נוגע בתיקייה.
 *
 * ב-production הנעילה לא רלוונטית: שם מתחברים ל-PostgreSQL, שנועד לחיבורים מקבילים.
 */

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    // אות 0 לא שולח כלום. הוא רק בודק אם התהליך קיים.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM אומר שהתהליך קיים אבל שייך למשתמש אחר.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** תופס את הנעילה ומחזיר פונקציה שמשחררת אותה. זורק שגיאה אם שרת אחר מחזיק בה. */
export function acquireDevDatabaseLock(dataDir: string): () => void {
  const lockPath = `${dataDir}.lock`;
  mkdirSync(dirname(lockPath), { recursive: true });
  const ownId = String(process.pid);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      // הדגל wx יוצר את הקובץ רק אם הוא לא קיים, בפעולה אחת, כך ששני תהליכים לא יכולים לזכות יחד.
      writeFileSync(lockPath, ownId, { flag: 'wx' });
      const release = (): void => {
        try {
          if (readFileSync(lockPath, 'utf8') === ownId) rmSync(lockPath, { force: true });
        } catch {
          // הקובץ כבר לא קיים.
        }
      };
      process.once('exit', release);
      return release;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

      let ownerPid = Number.NaN;
      try {
        ownerPid = Number(readFileSync(lockPath, 'utf8'));
      } catch {
        // הקובץ נמחק בינתיים. מנסים שוב.
      }
      if (isProcessAlive(ownerPid)) {
        throw new Error(
          [
            `Another server process (${ownerPid}) is already using the local development database.`,
            'Only one server instance can use this database. Stop the other process or use the instance that is already running.',
          ].join('\n'),
          { cause: error },
        );
      }
      // הנעילה נשארה משרת שנסגר בכוח. מותר לקחת אותה.
      rmSync(lockPath, { force: true });
    }
  }
  throw new Error('Could not lock the local development database. Try starting the server again.');
}
