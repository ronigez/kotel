# syntax=docker/dockerfile:1
#
# ה-Image של הכותל: שרת ה-API וקובצי הממשק הבנויים, בלי כלי פיתוח.
# הבנייה דורשת אינטרנט (הורדת תלויות). ההרצה לא דורשת שום חיבור החוצה.
#
# בנייה מתיקיית השורש של הפרויקט:
#   docker build -f docker/Dockerfile -t kotel-app:0.2.0 .
#
# תמונת הבסיס מתקבלת כפרמטר, כדי שאפשר יהיה להחליף אותה בתמונה שמאושרת ברשת
# הסגורה. לבנייה רשמית יש לנעול אותה גם לפי digest:
#   --build-arg NODE_IMAGE=node:24.14.0-bookworm-slim@sha256:<digest>
ARG NODE_IMAGE=node:24.14.0-bookworm-slim

# ---------- שלב 1: בנייה ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# npm ci מתקין בדיוק את הגרסאות שנעולות ב-package-lock.json.
RUN npm ci
COPY . .
RUN npm run build

# ---------- שלב 2: תלויות ריצה בלבד ----------
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --workspace @kotel/server && npm cache clean --force

# ---------- שלב 3: ה-Image הסופי ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    MIGRATIONS_DIR=/app/drizzle \
    WEB_DIST_DIR=/app/web
WORKDIR /app
RUN echo '{"name":"kotel-app","private":true,"type":"module"}' > package.json
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/drizzle ./drizzle
COPY --from=build /repo/apps/web/dist ./web

# משתמש שאינו root. ה-Image לא כותב לדיסק, ולכן אפשר להריץ אותו עם מערכת קבצים לקריאה בלבד.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/index.js"]
