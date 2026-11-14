# בנייה, ייצוא והעברה של ה-Image

> **שימו לב:** קובצי ה-Docker נכתבו בעמדת פיתוח שאין בה Docker, ולכן עדיין לא הורצו.
> לפני ההעברה הראשונה צריך לבנות ולהריץ אותם במחשב עם Docker, לפי הסעיף "בדיקה לפני העברה".

## בנייה (ברשת האזרחית)

מתיקיית השורש של הפרויקט:

```bash
docker build -f docker/Dockerfile -t kotel-app:0.2.0 .
```

לבנייה רשמית נועלים את תמונת הבסיס לפי digest, כדי שאותה בנייה תיתן תמיד אותה תוצאה:

```bash
docker pull node:24.14.0-bookworm-slim
docker inspect --format '{{index .RepoDigests 0}}' node:24.14.0-bookworm-slim
docker build -f docker/Dockerfile \
  --build-arg NODE_IMAGE=node:24.14.0-bookworm-slim@sha256:<digest> \
  -t kotel-app:0.2.0 .
```

אם ברשת הסגורה מאושרת תמונת בסיס אחרת, מעבירים אותה באותו פרמטר.

## בדיקה לפני העברה

סביבה מלאה עם PostgreSQL ו-Keycloak, שמדמה את הרשת הסגורה:

```bash
docker compose -f docker/compose.dev.yaml up --build
```

פותחים http://localhost:3000 ומתחברים כ-`dana` / `dana` או כ-`noa` / `noa` (מנהלת).

בדיקת ריצה בלי אינטרנט: מנתקים את המחשב מהרשת, מריצים שוב, ומוודאים שההתחברות והמסכים עובדים.

## ייצוא

```bash
docker save kotel-app:0.2.0 | gzip > kotel-app-0.2.0.tar.gz
sha256sum kotel-app-0.2.0.tar.gz > kotel-app-0.2.0.tar.gz.sha256
```

מעבירים במנגנון העברת הקבצים המאושר:

- `kotel-app-0.2.0.tar.gz` וקובץ ה-`sha256`
- `docker/compose.yaml`
- `.env.example`
- `CLOSED_NETWORK_SETUP.md`

קוד המקור לא מועבר.

## טעינה (ברשת הסגורה)

```bash
sha256sum -c kotel-app-0.2.0.tar.gz.sha256
docker load < kotel-app-0.2.0.tar.gz
```

ההמשך ב-[CLOSED_NETWORK_SETUP.md](../CLOSED_NETWORK_SETUP.md).

## עדכון גרסה

1. בונים Image עם תגית גרסה חדשה, מייצאים ומעבירים כמו למעלה.
2. מגבים את בסיס הנתונים.
3. טוענים את ה-Image, מעדכנים את `KOTEL_VERSION` ב-`.env`, ומריצים `docker compose up -d`.
4. ה-Migrations של הגרסה החדשה רצים אוטומטית בעלייה. הנתונים נשארים.

כדי לחזור לגרסה קודמת מחזירים את `KOTEL_VERSION`. אם הגרסה החדשה שינתה את הסכמה, משחזרים גם את הגיבוי.
