import { defineConfig } from 'drizzle-kit';

/** יצירת Migrations מהסכמה. לא דורש חיבור לבסיס נתונים. */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
