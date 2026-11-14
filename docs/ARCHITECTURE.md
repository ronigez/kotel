# ארכיטקטורה

## תמונה כללית

```
דפדפן ──HTTPS──> Reverse Proxy ארגוני ──> קונטיינר הכותל ──> PostgreSQL ארגוני
                                              │
                                              └──OIDC──> Keycloak ארגוני
```

קונטיינר אחד מריץ את שרת ה-API ומגיש את קובצי הממשק הבנויים. הוא לא שומר שום מצב בדיסק: כל הנתונים, כולל ה-Sessions, נמצאים ב-PostgreSQL. לכן אפשר להחליף גרסה או להריץ כמה עותקים במקביל בלי לאבד מידע.

## שכבות

| שכבה | מיקום | אחריות |
|---|---|---|
| Configuration | `apps/server/src/config` | קריאת משתני הסביבה ובדיקתם בעלייה |
| Database | `apps/server/src/db` | סכמה, חיבור, Migrations |
| Authentication | `apps/server/src/auth` | ספקי הזדהות, Sessions, תהליך התחברות |
| Authorization | `apps/server/src/http/access.ts` | הרשאות ו-CSRF לכל נתיב |
| לוגיקה עסקית | `apps/server/src/modules/*/*-service.ts` | הכללים של המערכת. לא יודעת מה זה HTTP |
| API | `apps/server/src/modules/*/*-routes.ts` | נתיבים, ולידציית קלט, קריאה לשירותים |
| Frontend | `apps/web/src` | מסכים ורכיבים בלבד |
| קוד משותף | `packages/shared` | ולידציות, טיפוסים וחישוב דרגות, זהים בשרת ובממשק |

כלל: נתיב לא ניגש לבסיס הנתונים ישירות, ושירות לא מכיר בקשות HTTP. הממשק לא מכיל כללים עסקיים, רק מציג ושולח.

## הזדהות

התהליך הוא OIDC Authorization Code עם PKCE, בתבנית BFF: הטוקנים מגיעים לשרת בלבד, והדפדפן מקבל Cookie אקראי מסוג httpOnly.

1. `GET /api/auth/login`: השרת יוצר state, nonce ו-PKCE verifier, שומר אותם בטבלה `login_attempts`, ומפנה ל-Keycloak.
2. Keycloak מחזיר את הדפדפן ל-`/api/auth/callback` עם קוד.
3. השרת מחליף את הקוד בטוקן, מאמת חתימה, state ו-nonce, ומוחק את ניסיון ההתחברות (שימוש חד-פעמי).
4. השרת יוצר או מעדכן את המשתמש, קובע תפקיד לפי הקבוצות, ויוצר Session.

ספק ההזדהות מוסתר מאחורי הממשק `AuthProvider` (`auth/provider.ts`). יש שני מימושים: `OidcAuthProvider` ו-`DevAuthProvider`. כדי להוסיף ספק אחר כותבים מימוש שלישי, ושום קוד אחר לא משתנה.

התפקיד (משתמש או מנהל Flow) נקבע לפי חברות בקבוצות שב-`ADMIN_GROUPS`, ומחושב מחדש בכל התחברות.

## הרשאות

כל נתיב תחת `/api` סגור כברירת מחדל ודורש משתמש מחובר. נתיב פתוח מסומן במפורש `access: 'public'`, ונתיב ניהול `access: 'admin'`. כך נתיב חדש שנשכח להגדיר לו הרשאה נשאר מוגן.

כל בקשה שמשנה נתונים חייבת לכלול את טוקן ה-CSRF של ה-Session בכותרת `x-csrf-token`.

## בסיס נתונים

PostgreSQL, עם Drizzle ORM. הסכמה מוגדרת ב-`db/schema.ts`, וה-Migrations נוצרים ממנה אוטומטית לתיקייה `apps/server/drizzle`.

טבלאות שלב 2: `users`, `sessions`, `login_attempts`, `audit_log`, `ranks`.

ה-Migrations רצים תחת נעילה (`pg_advisory_lock`), כך שכמה עותקים שעולים יחד לא מתנגשים.

בפיתוח ובבדיקות רץ PGlite, שהוא PostgreSQL מוטמע בתוך התהליך. הוא מקבל את אותם Migrations ואת אותן שאילתות, ולא נכלל ב-Image.

## בדיקות

- `packages/shared`: חישוב דרגות, ולידציית כינוי.
- `apps/server/test`: האפליקציה המלאה מול בסיס נתונים בזיכרון. כולל תהליך OIDC שלם מול ספק מדומה שחותם טוקנים אמיתיים (`fake-idp.ts`), CSRF, הרשאות, תפוגת Session, והגשת הממשק.

## החלטות

| החלטה | למה | חלופות שנשקלו | השלכה על הרשת הסגורה |
|---|---|---|---|
| Image אחד לשרת ולממשק | פריט אחד להעביר, אין CORS | Image נפרד ל-nginx | קובץ אחד בהעברה |
| Sessions בבסיס הנתונים | אפשר לנתק משתמש מיד, ולהריץ כמה עותקים | JWT בדפדפן, Redis | אין צורך בשירות נוסף |
| Cookie מסוג SameSite=Lax וטוקן CSRF | Strict לא נשלח בחזרה מ-Keycloak, וההתחברות נשברת | SameSite=Strict | אין |
| Drizzle | JavaScript טהור, בלי קבצים בינאריים | Prisma (תלוי ב-engine בינארי) | אין הורדות בזמן התקנה או ריצה |
| esbuild לבניית השרת | מהיר ופשוט. tsup נחסם במדיניות האבטחה של Windows בעמדת הפיתוח | tsup, tsc | אין |
| PGlite לפיתוח | פיתוח ובדיקות בלי Docker ובלי התקנות | PostgreSQL ב-Docker | לא נכלל ב-Image ונחסם ב-production |
| גופנים מ-npm (fontsource) | נארזים בבנייה לתוך הממשק | Google Fonts | אין שום טעינה חיצונית |
| CSP קשיח (`'self'` בלבד) | גם טעות בקוד לא תטען משאב חיצוני | CSP עם חריגות | הדפדפן עצמו חוסם פנייה החוצה |
| נתיבים סגורים כברירת מחדל | נתיב שנשכח נשאר מוגן | הרשאה לכל נתיב בנפרד | אין |
