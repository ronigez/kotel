# הקמת הכותל ברשת הסגורה

המסמך מפרט מה צריך לעשות אחרי שה-Image הועבר לרשת הסגורה. הוא מיועד לגורם התשתיות.

מה שכבר מוכן בתוך ה-Image ולא דורש פעולה: הקוד, כל התלויות, הגופנים, קובצי הממשק וה-Migrations. ה-Image לא מוריד שום דבר ולא פונה לאינטרנט.

מה שמוגדר רק כאן: החיבור ל-PostgreSQL, החיבור ל-Keycloak, כתובות, תעודות וסודות. הכול דרך משתני סביבה, בלי שינוי ב-Image.

גרסת המסמך: 0.2.0 (שלב 2). הוא יתעדכן עם כל גרסה.

## 1. תשתיות נדרשות

| תשתית | דרישה |
|---|---|
| סביבת הרצה | Docker עם Compose, או Kubernetes/OpenShift |
| PostgreSQL | גרסה 13 ומעלה |
| Keycloak | Realm ארגוני עם תמיכה ב-OIDC |
| Reverse Proxy או Ingress | מסיים TLS ומעביר לפורט 3000 של הקונטיינר |
| משאבים לקונטיינר | 0.5 CPU ו-512MB זיכרון מספיקים להתחלה |

## 2. פעולות

### 2.1 טעינת ה-Image

| | |
|---|---|
| **למה** | זו האפליקציה עצמה |
| **מי** | גורם התשתיות |
| **מה צריך** | `kotel-app-<גרסה>.tar.gz` וקובץ ה-`sha256` |
| **איך מוודאים** | `sha256sum -c` מחזיר OK, ו-`docker image ls kotel-app` מציג את הגרסה |

```bash
sha256sum -c kotel-app-0.2.0.tar.gz.sha256
docker load < kotel-app-0.2.0.tar.gz
```

ב-Kubernetes/OpenShift דוחפים את ה-Image ל-Registry הפנימי אחרי הטעינה.

### 2.2 בסיס נתונים

| | |
|---|---|
| **למה** | כל נתוני המערכת נשמרים בו, כולל ה-Sessions |
| **מי** | DBA |
| **מה צריך** | בסיס נתונים ריק בשם `kotel`, ומשתמש ייעודי שהוא הבעלים שלו |
| **איך מוודאים** | `psql "<DATABASE_URL>" -c "select 1"` מצליח מהשרת שמריץ את הקונטיינר |

```sql
CREATE ROLE kotel_app LOGIN PASSWORD '<סיסמה>';
CREATE DATABASE kotel OWNER kotel_app;
```

המשתמש צריך הרשאה ליצור טבלאות בבסיס הנתונים הזה, כי האפליקציה מריצה את ה-Migrations בעצמה. הוא לא צריך הרשאות על שום בסיס נתונים אחר.

**התוסף `pg_trgm`:** משמש לחיפוש לפי דמיון טקסט ולזיהוי בקשות דומות. בעלייה האפליקציה מנסה להתקין אותו בעצמה. מ-PostgreSQL 13 בעל בסיס הנתונים מורשה לכך, ולרוב לא נדרשת פעולה. אם ההתקנה חסומה אצלכם, ה-DBA מריץ פעם אחת `CREATE EXTENSION IF NOT EXISTS pg_trgm;` בבסיס הנתונים `kotel`. בלי התוסף המערכת עובדת, והחיפוש מתאים רק מילים מדויקות.

בדיקה: `select extname from pg_extension where extname = 'pg_trgm';` מחזיר שורה אחת.

גיבוי: יש לכלול את `kotel` בגיבוי השוטף של שרת ה-PostgreSQL.

### 2.3 Client ב-Keycloak

| | |
|---|---|
| **למה** | המשתמשים מתחברים עם המשתמש הארגוני שלהם |
| **מי** | מנהל ה-Keycloak |
| **מה צריך** | כתובת המערכת (`PUBLIC_URL`) |
| **איך מוודאים** | לחיצה על "התחברות ארגונית" מעבירה למסך ההתחברות של Keycloak וחוזרת למערכת |

הגדרות ה-Client:

| הגדרה | ערך |
|---|---|
| Client type | OpenID Connect |
| Client authentication | On (Confidential) |
| Standard flow | On |
| כל שאר ה-Flows | Off |
| Valid redirect URIs | `<PUBLIC_URL>/api/auth/callback` |
| Valid post logout redirect URIs | `<PUBLIC_URL>/login` |
| Web origins | ריק |

מה-Client לוקחים את ה-Client ID ואת ה-Client Secret.

### 2.4 העברת הקבוצות בטוקן

| | |
|---|---|
| **למה** | לפי הקבוצות המערכת קובעת מי מנהל Flow |
| **מי** | מנהל ה-Keycloak |
| **מה צריך** | שם הקבוצה הארגונית של מנהלי Flow |
| **איך מוודאים** | חבר בקבוצה מתחבר ורואה בתפריט את "ניהול". משתמש אחר לא רואה |

ב-Client, תחת Client scopes, מוסיפים Mapper מסוג **Group Membership**:

| הגדרה | ערך |
|---|---|
| Token Claim Name | `groups` |
| Add to ID token | On |
| Full group path | לא משנה. המערכת מתעלמת מהלוכסן המוביל |

אם הארגון משתמש ב-Roles ולא בקבוצות, מגדירים `OIDC_ROLE_CLAIM_PATH=realm_access.roles`. אם הקבוצות לא נכנסות ל-ID Token, מגדירים `OIDC_USE_USERINFO=true`.

### 2.5 תעודות

| | |
|---|---|
| **למה** | התקשורת עם המשתמשים, עם Keycloak ועם PostgreSQL מוצפנת |
| **מי** | גורם התשתיות |
| **מה צריך** | תעודת TLS לכתובת המערכת, ותעודת ה-CA הארגונית בפורמט PEM |
| **איך מוודאים** | הדפדפן מציג חיבור מאובטח, והאפליקציה עולה בלי שגיאות תעודה בלוג |

- תעודת ה-TLS של המערכת מותקנת ב-Reverse Proxy.
- תעודת ה-CA מוצמדת לקונטיינר כקובץ לקריאה בלבד, ומוגדרת ב-`NODE_EXTRA_CA_CERTS` (עבור Keycloak) וב-`DB_CA_CERT_PATH` (עבור PostgreSQL).

### 2.6 משתני סביבה

| | |
|---|---|
| **למה** | כאן מוגדר כל מה שמשתנה בין הסביבות |
| **מי** | גורם התשתיות |
| **מה צריך** | הפרטים מסעיפים 2.2 עד 2.5 |
| **איך מוודאים** | האפליקציה עולה. בלי PostgreSQL או OIDC היא מציגה הודעת הגדרה נדרשת; נתוני PGlite זמניים |

קובץ `.env` הוא אופציונלי. כדי להפעיל התחברות ארגונית ואחסון קבוע, מגדירים:

| משתנה | מה להזין |
|---|---|
| `NODE_ENV` | `production` |
| `PUBLIC_URL` | הכתובת שהמשתמשים פותחים, עם `https` |
| `TRUST_PROXY` | `true` כשיש Reverse Proxy אחד |
| `DATABASE_URL` | כתובת החיבור מסעיף 2.2 |
| `DB_SSL`, `DB_CA_CERT_PATH` | `verify-full` ונתיב תעודת ה-CA |
| `OIDC_ISSUER_URL` | כתובת ה-Realm, למשל `https://sso.../realms/<realm>` |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | מסעיף 2.3 |
| `ADMIN_GROUPS` | שם קבוצת מנהלי Flow מסעיף 2.4 |
| `BOOTSTRAP_FIRST_ADMIN` | ברירת מחדל `true`: המשתמש הראשון שמתחבר כשאין אף מנהל הופך למנהל. מומלץ שמי שתנהל את המערכת תתחבר ראשונה מיד אחרי ההתקנה. `false` מבטל |
| `NODE_EXTRA_CA_CERTS` | נתיב תעודת ה-CA |

את הסודות אפשר לספק גם כקבצים: `DATABASE_URL_FILE`, `OIDC_CLIENT_SECRET_FILE`. ב-Kubernetes משתמשים ב-Secret.

### 2.7 רשת ופורטים

| | |
|---|---|
| **למה** | הקונטיינר צריך להגיע לשני שירותים, והמשתמשים צריכים להגיע אליו |
| **מי** | גורם התשתיות |
| **מה צריך** | כללי Firewall |
| **איך מוודאים** | סעיף 3 |

| מ | אל | פורט |
|---|---|---|
| משתמשים | Reverse Proxy | 443 |
| Reverse Proxy | קונטיינר הכותל | 3000 |
| קונטיינר הכותל | PostgreSQL | 5432 |
| קונטיינר הכותל | Keycloak | 443 |
| דפדפני המשתמשים | Keycloak | 443 |

הקונטיינר לא צריך שום גישה אחרת החוצה.

ה-Reverse Proxy צריך להעביר את הכותרות `X-Forwarded-For` ו-`X-Forwarded-Proto`.

### 2.8 הרצה

**Docker Compose:**

```bash
docker compose -f compose.yaml up -d
```

**Kubernetes/OpenShift:** Helm Chart יסופק לקראת הפיילוט. ההגדרות העיקריות: `RUN_MIGRATIONS_ON_START=false` באפליקציה, ו-Job שמריץ `node dist/db/migrate-cli.js` לפני העלייה. Probes: liveness ב-`/api/health/live`, readiness ב-`/api/health/ready`.

## 3. בדיקות אחרי ההתקנה

| # | בדיקה | תוצאה צפויה |
|---|---|---|
| 1 | `curl https://<כתובת>/api/health/live` | `{"status":"ok"}` |
| 2 | `curl https://<כתובת>/api/health/ready` | `{"status":"ok"}`. מוכיח שיש חיבור ל-PostgreSQL |
| 3 | פתיחת הכתובת בדפדפן | אנימציית הכותל וכפתור "התחברות ארגונית" |
| 4 | התחברות כמשתמש רגיל | מעבר ל-Keycloak, חזרה, ומסך בחירת כינוי |
| 5 | בחירת כינוי ואווטאר | עמוד הבית עם הכינוי ועם הדרגה "אבן קטנה" |
| 6 | התחברות כחבר בקבוצת המנהלים | בתפריט מופיע "ניהול", ויומן הפעולות מציג את ההתחברויות |
| 7 | התנתקות | חזרה למסך הכניסה. התחברות חוזרת דורשת הזדהות ב-Keycloak |
| 8 | הפעלה מחדש של הקונטיינר | המשתמשים והכינויים נשארים |
| 9 | בדיקת לוג הקונטיינר | אין שגיאות, ואין ניסיון חיבור לכתובת חיצונית |

## 4. תקלות נפוצות

| תסמין | סיבה אפשרית | מה לעשות |
|---|---|---|
| אין אפשרות להתחבר ומסך הכניסה מציג שהמערכת לא הוגדרה | חסרים פרטי OIDC | מגדירים `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID` ו-`OIDC_CLIENT_SECRET` |
| `/api/health/ready` מחזיר 503 | אין חיבור לבסיס הנתונים | מגדירים `DATABASE_URL`, ובודקים Firewall ותעודה |
| "מערכת ההזדהות הארגונית לא זמינה" במסך הכניסה | הקונטיינר לא מגיע ל-Keycloak, או שתעודת ה-CA חסרה | בודקים Firewall, `OIDC_ISSUER_URL` ו-`NODE_EXTRA_CA_CERTS` |
| Keycloak מציג "Invalid redirect URI" | הכתובת ב-Client לא תואמת ל-`PUBLIC_URL` | מעדכנים את Valid redirect URIs לפי סעיף 2.3 |
| "ההתחברות לא הצליחה" אחרי חזרה מ-Keycloak | Client Secret שגוי, או שעון השרת לא מסונכרן | בודקים את הסוד ואת סנכרון השעון (NTP) |
| מנהל לא רואה את "ניהול" | הקבוצות לא מגיעות בטוקן, או שהשם שונה | בודקים את ה-Mapper מסעיף 2.4 ואת `ADMIN_GROUPS` |
| מתנתקים מיד אחרי התחברות | המערכת נפתחת ב-http, או שה-Proxy לא מעביר `X-Forwarded-Proto` | מוודאים https ו-`TRUST_PROXY` |
