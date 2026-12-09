import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  primaryKey,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * סכמת בסיס הנתונים של שלב 2: משתמשים, התחברות, יומן פעולות ודרגות.
 * טבלאות התוכן (בקשות, פניות, ניקוד) יתווספו ב-Migrations נפרדים בשלב 3.
 *
 * אחרי שינוי בקובץ הזה מריצים `npm run db:generate` כדי ליצור Migration.
 */

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const userRole = pgEnum('user_role', ['user', 'admin']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** המזהה הקבוע של המשתמש אצל ספק ההזדהות (sub). */
    idpSubject: text('idp_subject').notNull(),
    /** השם הארגוני. גלוי רק למשתמש עצמו ולמנהלי Flow. */
    realName: text('real_name').notNull(),
    email: text('email'),
    /** הכינוי שמשתמשים אחרים רואים. null עד שהמשתמש בוחר כינוי. */
    nickname: text('nickname'),
    avatarKey: text('avatar_key'),
    role: userRole('role').notNull().default('user'),
    /**
     * true אחרי שהתפקיד נקבע ידנית באפליקציה (או למנהל הראשון).
     * מאותו רגע Keycloak כבר לא דורס את התפקיד בהתחברות.
     */
    roleManagedInApp: boolean('role_managed_in_app').notNull().default(false),
    /** הדרגה הגבוהה ביותר שהמשתמש השיג. דרגה שהושגה לא יורדת. */
    highestRankLevel: integer('highest_rank_level').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    /** מנהל יכול להחריג משתמש מטבלת המובילים, למשל חשבון בדיקות. */
    excludedFromLeaderboard: boolean('excluded_from_leaderboard').notNull().default(false),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    lastLoginAt: timestamptz('last_login_at'),
    /** הביקור האחרון ב"מה חדש?". לפיו מסומנים עדכונים חדשים. */
    updatesSeenAt: timestamptz('updates_seen_at'),
  },
  (table) => [
    uniqueIndex('users_idp_subject_key').on(table.idpSubject),
    // ייחודיות בלי תלות באותיות גדולות וקטנות, כדי למנוע התחזות לכינוי קיים.
    uniqueIndex('users_nickname_lower_key').on(sql`lower(${table.nickname})`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SHA-256 של הטוקן שב-Cookie. הטוקן עצמו לא נשמר, כך שדליפת הטבלה לא חושפת Sessions. */
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    /** ה-ID Token מספק ההזדהות. נדרש כדי להתנתק גם אצלו. */
    idToken: text('id_token'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_key').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

/** מצב זמני של תהליך התחברות שהתחיל ועוד לא הסתיים. נמחק בשימוש הראשון. */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: text('id').primaryKey(),
    state: text('state').notNull(),
    nonce: text('nonce'),
    codeVerifier: text('code_verifier'),
    returnTo: text('return_to').notNull().default('/'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (table) => [index('login_attempts_expires_at_idx').on(table.expiresAt)],
);

/** יומן פעולות. נכתב רק על ידי השרת, ואין ממשק לעריכה או למחיקה שלו. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: timestamptz('at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: userRole('actor_role'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    details: jsonb('details').$type<Record<string, unknown>>(),
    ip: text('ip'),
  },
  (table) => [
    index('audit_log_at_idx').on(table.at),
    index('audit_log_actor_idx').on(table.actorUserId),
    index('audit_log_action_idx').on(table.action),
  ],
);

export const ranks = pgTable('ranks', {
  level: integer('level').primaryKey(),
  name: text('name').notNull(),
  minPoints: integer('min_points').notNull(),
});

/* ------------------------------------------------------------------ */
/* שלב 3: בקשות לקוביות, הצבעות, ניקוד והתראות                          */
/* ------------------------------------------------------------------ */

export const requestStatus = pgEnum('request_status', [
  'new',
  'reviewing',
  'approved',
  'in_development',
  'available',
  'rejected',
]);

export const cubeRequests = pgTable(
  'cube_requests',
  {
    /** מספר רץ. הוא גם המספר שהמשתמשים רואים ("בקשה 12"). */
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    /** המגיש. גלוי רק למנהלי Flow. */
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    need: text('need').notNull(),
    importance: text('importance').notNull().default(''),
    benefit: text('benefit').notNull().default(''),
    extra: text('extra').notNull().default(''),
    status: requestStatus('status').notNull().default('new'),
    /** ההסבר האחרון שמנהל צירף לשינוי סטטוס. חובה בדחייה. */
    statusNote: text('status_note'),
    /** אם הבקשה אוחדה לבקשה אחרת. בקשה שאוחדה לא מופיעה ברשימות. */
    mergedIntoId: integer('merged_into_id'),
    /** מספר ההצבעות. מחושב מחדש מטבלת ההצבעות בכל שינוי, באותה טרנזקציה. */
    voteCount: integer('vote_count').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    /** מחיקה רכה: הבקשה נשארת לצורכי תיעוד, אבל לא מוצגת. */
    deletedAt: timestamptz('deleted_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('cube_requests_author_idx').on(table.authorId),
    index('cube_requests_status_idx').on(table.status),
    index('cube_requests_votes_idx').on(table.voteCount),
    index('cube_requests_created_idx').on(table.createdAt),
  ],
);

export const requestVotes = pgTable(
  'request_votes',
  {
    requestId: integer('request_id')
      .notNull()
      .references(() => cubeRequests.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  // המפתח הראשי מבטיח הצבעה אחת לכל משתמש על כל בקשה, גם אם שתי בקשות מגיעות יחד.
  (table) => [primaryKey({ columns: [table.requestId, table.userId] }), index('request_votes_user_idx').on(table.userId)],
);

export const requestStatusHistory = pgTable(
  'request_status_history',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    requestId: integer('request_id')
      .notNull()
      .references(() => cubeRequests.id, { onDelete: 'cascade' }),
    fromStatus: requestStatus('from_status'),
    toStatus: requestStatus('to_status').notNull(),
    note: text('note'),
    changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (table) => [index('request_status_history_request_idx').on(table.requestId)],
);

/** גרסאות קודמות של בקשה. נשמרת רשומה בכל עריכה, עם השדות כפי שהיו לפניה. */
export const requestRevisions = pgTable(
  'request_revisions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    requestId: integer('request_id')
      .notNull()
      .references(() => cubeRequests.id, { onDelete: 'cascade' }),
    editedBy: uuid('edited_by').references(() => users.id, { onDelete: 'set null' }),
    editedByAdmin: boolean('edited_by_admin').notNull().default(false),
    before: jsonb('before').$type<Record<string, string>>().notNull(),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (table) => [index('request_revisions_request_idx').on(table.requestId)],
);

/**
 * יומן הניקוד. כל שורה היא זיכוי אחד: מי, על איזו פעולה, על איזה פריט ומתי.
 *
 * אין במערכת "מספר נקודות" שמתעדכן. הניקוד של משתמש הוא סכום השורות הפעילות
 * שלו, והניקוד השבועי הוא סכום השורות הפעילות שנוצרו השבוע. שלילת נקודות
 * מסמנת את השורה כמבוטלת (reversed_at) ולא מוחקת אותה, כך שנשאר תיעוד מלא.
 *
 * האינדקס הייחודי מבטיח שאי אפשר לקבל נקודות פעמיים על אותה פעולה ואותו פריט,
 * גם אם יש באג בקוד וגם אם שתי בקשות מגיעות באותו רגע.
 */
export const pointsLedger = pgTable(
  'points_ledger',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    points: integer('points').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    reversedAt: timestamptz('reversed_at'),
    reverseReason: text('reverse_reason'),
  },
  (table) => [
    uniqueIndex('points_ledger_active_key')
      .on(table.userId, table.action, table.targetType, table.targetId)
      .where(sql`${table.reversedAt} is null`),
    index('points_ledger_user_idx').on(table.userId, table.createdAt),
    index('points_ledger_target_idx').on(table.targetType, table.targetId),
  ],
);

/** כמה נקודות שווה כל פעולה. מנהל יוכל לשנות את הערכים ממסך הניהול. */
export const pointRules = pgTable('point_rules', {
  action: text('action').primaryKey(),
  points: integer('points').notNull(),
  label: text('label').notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    readAt: timestamptz('read_at'),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.id)],
);

/* ------------------------------------------------------------------ */
/* פניות, תגובות, עדכונים, דיווחים, אתגרים והישגים                      */
/* ------------------------------------------------------------------ */

export const inquiryType = pgEnum('inquiry_type', ['question', 'suggestion', 'bug']);
export const inquiryVisibility = pgEnum('inquiry_visibility', ['public', 'private']);
export const inquiryStatus = pgEnum('inquiry_status', ['open', 'answered', 'closed']);
export const bugStatus = pgEnum('bug_status', ['new', 'in_progress', 'awaiting_verification', 'resolved', 'closed']);

export const inquiries = pgTable(
  'inquiries',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    type: inquiryType('type').notNull(),
    /** פנייה פרטית גלויה רק לפותח שלה ולמנהלי Flow. */
    visibility: inquiryVisibility('visibility').notNull(),
    status: inquiryStatus('status').notNull().default('open'),
    bugStatus: bugStatus('bug_status').notNull().default('new'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    cubeName: text('cube_name').notNull().default(''),
    /** רלוונטי לדיווחי תקלות: מנהל אישר שהתקלה אמיתית. */
    bugVerified: boolean('bug_verified').notNull().default(false),
    /** התגובה שמנהל סימן כתשובה הרשמית של צוות Flow. */
    officialAnswerId: integer('official_answer_id'),
    /** הקובייה מהקטלוג. הרשאות בעל קובייה נקבעות רק לפי המזהה הזה, לא לפי cube_name. */
    cubeId: integer('cube_id').references(() => cubes.id, { onDelete: 'set null' }),
    /** מי אימת שהתקלה נפתרה, ומתי. */
    resolutionVerifiedBy: uuid('resolution_verified_by').references(() => users.id, { onDelete: 'set null' }),
    resolutionVerifiedAt: timestamptz('resolution_verified_at'),
    commentCount: integer('comment_count').notNull().default(0),
    lastActivityAt: timestamptz('last_activity_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('inquiries_author_idx').on(table.authorId),
    index('inquiries_activity_idx').on(table.lastActivityAt),
    index('inquiries_type_idx').on(table.type),
    index('inquiries_cube_idx').on(table.cubeId),
  ],
);

/** תגובות על בקשות ועל פניות. target_type ו-target_id מצביעים על הדיון. */
export const comments = pgTable(
  'comments',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    targetType: text('target_type').notNull(),
    targetId: integer('target_id').notNull(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    /** מנהל הסתיר את התגובה. היא נשארת לתיעוד, והתוכן לא מוצג למשתמשים. */
    isHidden: boolean('is_hidden').notNull().default(false),
    editedByAdmin: boolean('edited_by_admin').notNull().default(false),
    likeCount: integer('like_count').notNull().default(0),
    helpfulCount: integer('helpful_count').notNull().default(0),
    deletedAt: timestamptz('deleted_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('comments_target_idx').on(table.targetType, table.targetId, table.id),
    index('comments_author_idx').on(table.authorId),
    index('comments_created_idx').on(table.createdAt),
  ],
);

/** לייקים וסימוני "מועילה". המפתח הראשי מבטיח סימון אחד מכל סוג לכל משתמש. */
export const commentReactions = pgTable(
  'comment_reactions',
  {
    commentId: integer('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.commentId, table.userId, table.kind] }),
    index('comment_reactions_user_idx').on(table.userId, table.kind, table.createdAt),
  ],
);

/** הנוסח המקורי של תגובה שמנהל ערך. */
export const commentRevisions = pgTable('comment_revisions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  commentId: integer('comment_id')
    .notNull()
    .references(() => comments.id, { onDelete: 'cascade' }),
  editedBy: uuid('edited_by').references(() => users.id, { onDelete: 'set null' }),
  before: text('before').notNull(),
  at: timestamptz('at').notNull().defaultNow(),
});

export const flowUpdates = pgTable(
  'flow_updates',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    cubeName: text('cube_name').notNull().default(''),
    iconKey: text('icon_key').notNull().default('cube'),
    isPinned: boolean('is_pinned').notNull().default(false),
    /** הקובייה מהקטלוג, בעדכון של בעל קובייה. */
    cubeId: integer('cube_id').references(() => cubes.id, { onDelete: 'set null' }),
    isImportant: boolean('is_important').notNull().default(false),
    linkUrl: text('link_url').notNull().default(''),
    /** null פירושו שהעדכון לא מפורסם, ורק מנהלים רואים אותו. */
    publishedAt: timestamptz('published_at'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('flow_updates_published_idx').on(table.publishedAt),
    index('flow_updates_cube_idx').on(table.cubeId),
    index('flow_updates_author_idx').on(table.authorId),
  ],
);

/** תמונה של עדכון. בטבלה נפרדת, כדי שרשימת העדכונים לא תטען תמונות. */
export const updateImages = pgTable('update_images', {
  updateId: integer('update_id')
    .primaryKey()
    .references(() => flowUpdates.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  /** base64. */
  data: text('data').notNull(),
});

/** קטלוג הקוביות. קובייה לא נמחקת אלא מסומנת כלא פעילה, כדי לשמור היסטוריה. */
export const cubes = pgTable(
  'cubes',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('cubes_name_lower_key').on(sql`lower(${table.name})`)],
);

/** שיוך בעלי קוביות. רבים לרבים. */
export const cubeOwners = pgTable(
  'cube_owners',
  {
    cubeId: integer('cube_id')
      .notNull()
      .references(() => cubes.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamptz('assigned_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.cubeId, table.userId] }), index('cube_owners_user_idx').on(table.userId)],
);

export const contentReports = pgTable(
  'content_reports',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(),
    targetId: integer('target_id').notNull(),
    reason: text('reason').notNull().default(''),
    status: text('status').notNull().default('open'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamptz('resolved_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    // משתמש מדווח פעם אחת על כל פריט.
    uniqueIndex('content_reports_once_key').on(table.reporterId, table.targetType, table.targetId),
    index('content_reports_status_idx').on(table.status),
  ],
);

export const challenges = pgTable('challenges', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  metric: text('metric').notNull(),
  target: integer('target').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const achievements = pgTable('achievements', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    achievementKey: text('achievement_key')
      .notNull()
      .references(() => achievements.key, { onDelete: 'cascade' }),
    awardedAt: timestamptz('awarded_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.achievementKey] })],
);

/** מי סיים כל שבוע במקום הראשון. נרשם פעם אחת לכל שבוע, אחרי שהוא נגמר. */
export const weeklyWinners = pgTable('weekly_winners', {
  weekStart: timestamptz('week_start').primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  points: integer('points').notNull().default(0),
  recordedAt: timestamptz('recorded_at').notNull().defaultNow(),
});

/** הגדרות שמנהל משנה מהממשק, למשל אילו אזורים מוצגים בעמוד הבית. */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export type InquiryRow = typeof inquiries.$inferSelect;
export type CubeRow = typeof cubes.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
export type FlowUpdateRow = typeof flowUpdates.$inferSelect;
export type ContentReportRow = typeof contentReports.$inferSelect;
export type ChallengeRow = typeof challenges.$inferSelect;

export type CubeRequestRow = typeof cubeRequests.$inferSelect;
export type PointsLedgerRow = typeof pointsLedger.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type LoginAttemptRow = typeof loginAttempts.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type RankRow = typeof ranks.$inferSelect;
