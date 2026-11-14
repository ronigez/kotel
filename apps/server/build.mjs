import { readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

/**
 * בניית השרת לקובצי JavaScript שרצים ב-Node בלי כלי פיתוח.
 * הקוד המשותף (‎@kotel/shared‎) נארז פנימה. שאר התלויות נשארות חיצוניות
 * ונטענות מ-node_modules, כדי שגרסאותיהן יישארו נעולות ב-package-lock.
 */
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = [
  ...Object.keys(pkg.dependencies ?? {}),
  // PGlite משמש רק בפיתוח ובבדיקות, ולא נכלל ב-Image.
  '@electric-sql/pglite',
];

rmSync(new URL('./dist', import.meta.url), { recursive: true, force: true });

await build({
  entryPoints: ['src/index.ts', 'src/db/migrate-cli.ts'],
  outdir: 'dist',
  bundle: true,
  splitting: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: true,
  external,
  logLevel: 'info',
});
