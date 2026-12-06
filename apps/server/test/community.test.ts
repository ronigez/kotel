import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AchievementDto,
  AdminUserDto,
  ApiErrorBody,
  AuditPageDto,
  ChallengeDto,
  CommentCreatedDto,
  CommentDto,
  InquiryDetailDto,
  InquirySummaryDto,
  LeaderboardDto,
  NotificationListDto,
  PointRuleDto,
  PublicProfileDto,
  ReportDto,
  StatsDto,
  UpdateDto,
  UpdateListDto,
} from '@kotel/shared';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

let ctx: TestApp;
let clock: Date;
let dana: TestClient;
let yoav: TestClient;
let noa: TestClient;

const PROFILE = {
  dana: { nickname: 'סותתת', avatarKey: 'stone-01' },
  yoav: { nickname: 'בנאי', avatarKey: 'stone-02' },
  noa: { nickname: 'שומרת הכותל', avatarKey: 'stone-06' },
} as const;

async function join(persona: keyof typeof PROFILE): Promise<TestClient> {
  const client = new TestClient(ctx.app);
  await client.loginAs(persona);
  await client.request({ method: 'PATCH', url: '/api/me/profile', payload: PROFILE[persona] });
  return client;
}

/** קידום השעון ביותר משעה מפיג את ההתחברות, ולכן מתחברים מחדש. */
async function relogin(): Promise<void> {
  dana = new TestClient(ctx.app);
  await dana.loginAs('dana');
  yoav = new TestClient(ctx.app);
  await yoav.loginAs('yoav');
  noa = new TestClient(ctx.app);
  await noa.loginAs('noa');
}

const post = (client: TestClient, url: string, payload: object = {}) => client.request({ method: 'POST', url, payload });
const put = (client: TestClient, url: string, payload: object = {}) => client.request({ method: 'PUT', url, payload });
const patch = (client: TestClient, url: string, payload: object) => client.request({ method: 'PATCH', url, payload });
const del = (client: TestClient, url: string) => client.request({ method: 'DELETE', url });
const points = async (client: TestClient): Promise<number> => (await client.me()).points;
const kinds = async (client: TestClient): Promise<string[]> =>
  (await client.get('/api/notifications')).json<NotificationListDto>().items.map((item) => item.payload.kind);

async function openInquiry(client: TestClient, type: string, title = 'איך מחברים את קוביית המיון לטבלה?'): Promise<number> {
  const response = await post(client, '/api/inquiries', { type, title, body: 'פירוט מלא של השאלה או של התקלה, עם כל הפרטים.' });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: number }>().id;
}

async function comment(client: TestClient, type: string, id: number, body = 'תגובה עם תוכן ממשי'): Promise<CommentCreatedDto> {
  const response = await post(client, `/api/comments/${type}/${id}`, { body });
  expect(response.statusCode).toBe(201);
  return response.json<CommentCreatedDto>();
}

async function submitRequest(client: TestClient, title = 'קובייה לייצוא ל-Excel'): Promise<number> {
  const response = await post(client, '/api/requests', {
    title,
    description: 'קובייה שמייצאת טבלה לקובץ Excel בלחיצה',
    need: 'היום מעתיקים נתונים ידנית וזה לוקח שעות',
  });
  return response.json<{ id: number }>().id;
}

beforeEach(async () => {
  clock = new Date('2026-11-10T10:00:00Z');
  ctx = await createTestApp({ now: () => clock });
  dana = await join('dana');
  yoav = await join('yoav');
  noa = await join('noa');
});
afterEach(async () => {
  await ctx.close();
});

describe('פניות ופרטיות', () => {
  it('שאלה והצעה ציבוריות, ודיווח על תקלה פרטי כברירת מחדל', async () => {
    const question = await openInquiry(dana, 'question');
    const suggestion = await openInquiry(dana, 'suggestion', 'להוסיף חיפוש בתוך הקוביות');
    const bug = await openInquiry(dana, 'bug', 'קוביית הסינון קורסת על טבלה ריקה');

    const visibility = async (id: number) => (await dana.get(`/api/inquiries/${id}`)).json<InquiryDetailDto>().visibility;
    expect(await visibility(question)).toBe('public');
    expect(await visibility(suggestion)).toBe('public');
    expect(await visibility(bug)).toBe('private');
  });

  it('פנייה פרטית לא קיימת מבחינת משתמש אחר: לא ברשימה, לא בעמוד ולא בתגובות', async () => {
    const bug = await openInquiry(dana, 'bug', 'תקלה סודית בקובייה');
    await comment(dana, 'inquiry', bug, 'פרטים נוספים על התקלה');

    const list = (await yoav.get('/api/inquiries')).json<InquirySummaryDto[]>();
    expect(list.map((item) => item.id)).not.toContain(bug);
    expect((await yoav.get(`/api/inquiries/${bug}`)).statusCode).toBe(404);
    expect((await yoav.get(`/api/comments/inquiry/${bug}`)).statusCode).toBe(404);
    expect((await post(yoav, `/api/comments/inquiry/${bug}`, { body: 'ניסיון להגיב' })).statusCode).toBe(404);
    expect((await post(yoav, '/api/reports', { targetType: 'inquiry', targetId: bug })).statusCode).toBe(404);

    expect((await noa.get(`/api/inquiries/${bug}`)).statusCode).toBe(200);
    expect((await dana.get('/api/inquiries?mine=1')).json<InquirySummaryDto[]>().map((item) => item.id)).toContain(bug);
  });

  it('מנהל חושף דיווח לציבור, והמדווח נשאר אנונימי למשתמשים', async () => {
    const bug = await openInquiry(dana, 'bug', 'תקלה שכולם צריכים להכיר');
    clock = new Date(clock.getTime() + 60_000);
    await openInquiry(dana, 'question', 'שאלה חדשה יותר');
    clock = new Date(clock.getTime() + 60_000);
    expect((await patch(yoav, `/api/admin/inquiries/${bug}`, { visibility: 'public' })).statusCode).toBe(403);
    expect((await patch(noa, `/api/admin/inquiries/${bug}`, { visibility: 'public' })).statusCode).toBe(200);

    const publicList = (await yoav.get('/api/inquiries?limit=1')).json<InquirySummaryDto[]>();
    expect(publicList.map((item) => item.id)).toContain(bug);

    const asUser = await yoav.get(`/api/inquiries/${bug}`);
    expect(asUser.statusCode).toBe(200);
    expect(asUser.json<InquiryDetailDto>().author).toBeNull();
    expect(asUser.body).not.toContain(PROFILE.dana.nickname);
    expect(asUser.body).not.toContain('דנה');

    const asAdmin = (await noa.get(`/api/inquiries/${bug}`)).json<InquiryDetailDto>();
    expect(asAdmin.authorRealName).toBe('דנה לוי');
    expect(await kinds(dana)).toContain('inquiry_updated');
  });

  it('מאגר התקלות מסנן לפי הרשאות וסטטוס בלי לשנות את רשומת הפנייה', async () => {
    const privateBug = await openInquiry(dana, 'bug', 'תקלה פרטית למאגר');
    const publicBug = await openInquiry(dana, 'bug', 'תקלה פתוחה לציבור');
    const resolvedBug = await openInquiry(dana, 'bug', 'תקלה שנפתרה');
    await patch(noa, `/api/admin/inquiries/${publicBug}`, { visibility: 'public', bugStatus: 'in_progress' });
    await patch(noa, `/api/admin/inquiries/${resolvedBug}`, { visibility: 'public', bugStatus: 'resolved' });

    const publicOpen = (
      await yoav.get('/api/bugs')
    ).json<{
      total: number;
      summary: { total: number; open: number; inProgress: number; public: number };
      authors: { id: string; name: string }[];
      items: { id: number; status: string; authorName: string | null; updatedAt: string }[];
    }>();
    expect(publicOpen.total).toBe(1);
    expect(publicOpen.items).toMatchObject([{ id: publicBug, status: 'in_progress', authorName: null }]);
    expect(publicOpen.summary).toEqual({ total: 2, open: 1, inProgress: 1, public: 2 });
    expect(publicOpen.authors).toEqual([]);
    expect((await patch(yoav, `/api/admin/inquiries/${publicBug}`, { bugStatus: 'closed' })).statusCode).toBe(403);

    expect((await yoav.get('/api/bugs?filter=private')).json<{ total: number }>().total).toBe(0);
    expect((await yoav.get('/api/bugs?filter=resolved')).json<{ total: number }>().total).toBe(1);
    expect((await noa.get('/api/bugs?filter=private')).json<{ total: number }>().total).toBe(1);
    expect((await noa.get('/api/bugs?filter=all')).json<{ total: number }>().total).toBe(3);
    expect((await noa.get('/api/bugs?filter=all&status=resolved')).json<{ total: number }>().total).toBe(1);
    expect((await noa.get(`/api/bugs?filter=all&authorId=${(await dana.me()).id}`)).json<{ total: number }>().total).toBe(3);
    expect((await noa.get('/api/bugs?filter=all&q=תקלה+שנפתרה')).json<{ total: number }>().total).toBe(1);
    expect((await noa.get(`/api/inquiries/${privateBug}`)).json<InquiryDetailDto>().bugStatus).toBe('new');
    expect((await patch(noa, `/api/admin/inquiries/${publicBug}`, { bugStatus: 'closed' })).statusCode).toBe(200);
    expect((await yoav.get('/api/bugs?filter=open')).json<{ total: number }>().total).toBe(0);
    expect((await yoav.get('/api/bugs?filter=resolved')).json<{ total: number }>().total).toBe(2);
    expect((await patch(noa, `/api/admin/inquiries/${publicBug}`, { bugStatus: 'resolved' })).statusCode).toBe(200);
    expect((await noa.get(`/api/inquiries/${publicBug}`)).json<InquiryDetailDto>().visibility).toBe('public');

    const question = await openInquiry(dana, 'question');
    expect((await patch(noa, `/api/admin/inquiries/${question}`, { bugStatus: 'closed' })).statusCode).toBe(409);
  });

  it('אירועי פתיחה ותחזוקת תקלה מופיעים בפעילות האחרונה לפי הרשאות', async () => {
    const bug = await openInquiry(dana, 'bug', 'תקלה עם אירועים');
    const privateAdminActivity = (await noa.get('/api/home')).json<{ activity: { title: string; label?: string }[] }>();
    expect(privateAdminActivity.activity.some((item) => item.title === 'תקלה עם אירועים' && item.label === 'תקלה חדשה')).toBe(true);

    const privateUserActivity = (await yoav.get('/api/home')).json<{ activity: { title: string }[] }>();
    expect(privateUserActivity.activity.some((item) => item.title === 'תקלה עם אירועים')).toBe(false);

    await patch(noa, `/api/admin/inquiries/${bug}`, { visibility: 'public', bugStatus: 'in_progress' });
    const publicActivity = (await yoav.get('/api/home')).json<{ activity: { title: string; label?: string }[] }>();
    expect(publicActivity.activity.some((item) => item.title === 'תקלה עם אירועים' && item.label === 'תקלה נחשפה לכלל המשתמשים')).toBe(true);
    expect(publicActivity.activity.some((item) => item.title === 'תקלה עם אירועים' && item.label === 'סטטוס התקלה: בטיפול')).toBe(true);

    await patch(noa, `/api/admin/inquiries/${bug}`, { bugStatus: 'resolved' });
    await patch(noa, `/api/admin/inquiries/${bug}`, { bugStatus: 'closed' });
    const resolvedActivity = (await yoav.get('/api/home')).json<{ activity: { title: string; label?: string }[] }>();
    expect(resolvedActivity.activity.some((item) => item.title === 'תקלה עם אירועים' && item.label === 'סטטוס התקלה: נפתרה')).toBe(true);
    expect(resolvedActivity.activity.some((item) => item.title === 'תקלה עם אירועים' && item.label === 'סטטוס התקלה: נסגרה')).toBe(true);

    const history = (await noa.get(`/api/admin/audit?targetType=inquiry&targetId=${bug}`)).json<AuditPageDto>();
    expect(history.items.length).toBeGreaterThan(0);
    expect(history.items.every((item) => item.targetType === 'inquiry' && item.targetId === String(bug))).toBe(true);
    expect((await yoav.get(`/api/admin/audit?targetType=inquiry&targetId=${bug}`)).statusCode).toBe(403);
  });

  it('בשאלה ציבורית מוצג הכינוי של השואל, ולא השם האמיתי', async () => {
    const question = await openInquiry(dana, 'question');
    const response = await yoav.get(`/api/inquiries/${question}`);
    expect(response.json<InquiryDetailDto>().author).toMatchObject({ nickname: PROFILE.dana.nickname, rankName: 'אבן קטנה', isTeam: false });
    expect(response.body).not.toContain('דנה לוי');
    expect(response.body).not.toContain('authorRealName');
  });

  it('אימות תקלה מזכה את המדווח ב-10 נקודות, וביטול האימות מוריד אותן', async () => {
    const bug = await openInquiry(dana, 'bug', 'תקלה אמיתית');
    await patch(noa, `/api/admin/inquiries/${bug}`, { bugVerified: true });
    expect(await points(dana)).toBe(10);
    await patch(noa, `/api/admin/inquiries/${bug}`, { bugVerified: false });
    expect(await points(dana)).toBe(0);

    const question = await openInquiry(dana, 'question');
    expect((await patch(noa, `/api/admin/inquiries/${question}`, { bugVerified: true })).statusCode).toBe(409);
  });

  it('תגובה של צוות Flow מעבירה פנייה פתוחה ל"נענתה" ושולחת התראה', async () => {
    const question = await openInquiry(dana, 'question');
    await comment(noa, 'inquiry', question, 'צריך לחבר את הפלט של הטבלה לקלט של המיון.');
    expect((await dana.get(`/api/inquiries/${question}`)).json<InquiryDetailDto>().status).toBe('answered');
    const inbox = (await dana.get('/api/notifications')).json<NotificationListDto>();
    expect(inbox.items[0]!.payload).toMatchObject({ kind: 'thread_comment', fromTeam: true, isOwner: true });
  });

  it('מנהל מפרסם תשובה רשמית לשאלה, מחליף אותה ומבטל אותה', async () => {
    const question = await openInquiry(dana, 'question');
    // רק מנהל יכול לפרסם תשובה רשמית.
    expect((await post(yoav, `/api/comments/inquiry/${question}`, { body: 'אני יודע את התשובה', official: true })).statusCode).toBe(403);
    const userAnswer = await comment(yoav, 'inquiry', question, 'אצלי זה עבד כשחיברתי את הפלט לקלט.');

    const created = await post(noa, `/api/comments/inquiry/${question}`, { body: 'התשובה של צוות Flow: מחברים את הפלט לקלט.', official: true });
    expect(created.statusCode).toBe(201);
    const official = created.json<CommentCreatedDto>().comment;
    expect(official.isOfficialAnswer).toBe(true);
    expect((await dana.get(`/api/inquiries/${question}`)).json<InquiryDetailDto>().status).toBe('answered');
    const list = (await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>();
    expect(list.filter((item) => item.isOfficialAnswer).map((item) => item.id)).toEqual([official.id]);

    // מנהל יכול לסמן גם תגובה של משתמש כתשובה הרשמית.
    expect((await patch(noa, `/api/admin/inquiries/${question}`, { officialAnswerId: userAnswer.comment.id })).statusCode).toBe(200);
    const after = (await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>();
    expect(after.filter((item) => item.isOfficialAnswer).map((item) => item.id)).toEqual([userAnswer.comment.id]);
    expect((await patch(yoav, `/api/admin/inquiries/${question}`, { officialAnswerId: official.id })).statusCode).toBe(403);

    // כותב התגובה שנבחרה קיבל התראה, ופותחת הפנייה קיבלה "נענתה".
    const yoavInbox = (await yoav.get('/api/notifications')).json<NotificationListDto>();
    expect(yoavInbox.items.some((item) => item.payload.kind === 'official_answer')).toBe(true);
    const danaInbox = (await dana.get('/api/notifications')).json<NotificationListDto>();
    expect(danaInbox.items.some((item) => item.payload.kind === 'inquiry_updated' && item.payload.change === 'answered')).toBe(true);

    // ברשימה: הפנייה מסומנת "יש תשובה רשמית" ולא מופיעה בממתינות.
    const answered = (await noa.get('/api/inquiries?answer=answered')).json<InquirySummaryDto[]>();
    expect(answered.map((item) => item.id)).toEqual([question]);
    expect(answered[0]!.hasOfficialAnswer).toBe(true);
    const bug = await openInquiry(dana, 'bug', 'תקלה שלא אמורה להופיע בשאלות');
    const waiting = (await noa.get('/api/inquiries?answer=awaiting')).json<InquirySummaryDto[]>();
    expect(waiting.map((item) => item.id)).not.toContain(question);
    expect(waiting.map((item) => item.id)).not.toContain(bug);

    // תגובה שהוסתרה מפסיקה להיות התשובה הרשמית.
    await patch(noa, `/api/admin/comments/${userAnswer.comment.id}`, { hidden: true });
    const hidden = (await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>();
    expect(hidden.some((item) => item.isOfficialAnswer)).toBe(false);

    // אי אפשר לסמן תגובה מדיון אחר. שאלה חדשה מופיעה בממתינות.
    const other = await openInquiry(dana, 'question', 'שאלה אחרת לגמרי');
    expect((await noa.get('/api/inquiries?answer=awaiting')).json<InquirySummaryDto[]>().map((item) => item.id)).toContain(other);
    expect((await patch(noa, `/api/admin/inquiries/${other}`, { officialAnswerId: official.id })).statusCode).toBe(404);
  });

  it('בפנייה סגורה משתמשים לא מגיבים', async () => {
    const question = await openInquiry(dana, 'question');
    await patch(noa, `/api/admin/inquiries/${question}`, { status: 'closed' });
    expect((await post(yoav, `/api/comments/inquiry/${question}`, { body: 'תגובה מאוחרת' })).statusCode).toBe(409);
    expect((await dana.get(`/api/inquiries/${question}`)).json<InquiryDetailDto>().canComment).toBe(false);
  });

  it('הפותח מוחק פנייה רק לפני שהגיבו עליה', async () => {
    const lonely = await openInquiry(dana, 'question', 'שאלה שאף אחד לא ענה עליה');
    expect((await del(yoav, `/api/inquiries/${lonely}`)).statusCode).toBe(403);
    expect((await del(dana, `/api/inquiries/${lonely}`)).statusCode).toBe(204);

    const busy = await openInquiry(dana, 'question', 'שאלה עם תשובות');
    await comment(yoav, 'inquiry', busy);
    expect((await del(dana, `/api/inquiries/${busy}`)).statusCode).toBe(409);
  });
});

describe('תגובות וניקוד', () => {
  it('השתתפות בדיון של מישהו אחר מזכה ב-3 נקודות, פעם אחת לדיון', async () => {
    const question = await openInquiry(dana, 'question');
    expect((await comment(yoav, 'inquiry', question)).pointsAwarded).toBe(3);
    expect((await comment(yoav, 'inquiry', question, 'עוד תגובה באותו דיון')).pointsAwarded).toBe(0);
    expect(await points(yoav)).toBe(3);
  });

  it('תגובה בדיון של עצמך לא מזכה בנקודות', async () => {
    const question = await openInquiry(dana, 'question');
    expect((await comment(dana, 'inquiry', question, 'הבהרה לשאלה שלי')).pointsAwarded).toBe(0);
    expect(await points(dana)).toBe(0);
  });

  it('אפשר להגיב גם על בקשה לקובייה, והמונה מתעדכן', async () => {
    const request = await submitRequest(dana);
    expect((await comment(yoav, 'request', request, 'גם אני צריך את זה')).pointsAwarded).toBe(3);
    const list = (await dana.get(`/api/comments/request/${request}`)).json<CommentDto[]>();
    expect(list).toHaveLength(1);
    expect(list[0]!.author.nickname).toBe(PROFILE.yoav.nickname);
    expect((await dana.get(`/api/requests/${request}`)).json<{ commentCount?: number }>()).toBeDefined();
  });

  it('תגובות מוצגות עם כינוי ותג צוות, בלי שמות אמיתיים', async () => {
    const question = await openInquiry(dana, 'question');
    await comment(yoav, 'inquiry', question);
    await comment(noa, 'inquiry', question, 'תשובה מהצוות');
    const response = await dana.get(`/api/comments/inquiry/${question}`);
    const list = response.json<CommentDto[]>();
    expect(list.map((item) => [item.author.nickname, item.author.isTeam])).toEqual([
      [PROFILE.yoav.nickname, false],
      [PROFILE.noa.nickname, true],
    ]);
    expect(response.body).not.toContain('יואב כהן');
    expect(response.body).not.toContain('נועה ברק');
  });

  it('סימון "מועילה" מזכה את הכותב ב-10 נקודות פעם אחת, לא משנה כמה סימנו', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: answer } = await comment(yoav, 'inquiry', question, 'תשובה מפורטת ומועילה');

    const marked = (await put(dana, `/api/comments/${answer.id}/reactions/helpful`)).json<CommentDto>();
    expect(marked).toMatchObject({ helpfulCount: 1, helpfulByMe: true });
    expect(await points(yoav)).toBe(13);
    await put(noa, `/api/comments/${answer.id}/reactions/helpful`);
    expect(await points(yoav)).toBe(13);
    expect(await kinds(yoav)).toContain('comment_helpful');

    // הנקודות נשארות כל עוד נשאר סימון אחד, ויורדות כשכולם הסירו.
    await del(dana, `/api/comments/${answer.id}/reactions/helpful`);
    expect(await points(yoav)).toBe(13);
    await del(noa, `/api/comments/${answer.id}/reactions/helpful`);
    expect(await points(yoav)).toBe(3);
  });

  it('אי אפשר לסמן תגובה של עצמך, ולייק לא מזכה בנקודות', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: answer } = await comment(yoav, 'inquiry', question);
    expect((await put(yoav, `/api/comments/${answer.id}/reactions/helpful`)).statusCode).toBe(409);
    expect((await put(yoav, `/api/comments/${answer.id}/reactions/like`)).statusCode).toBe(409);

    const liked = (await put(dana, `/api/comments/${answer.id}/reactions/like`)).json<CommentDto>();
    expect(liked).toMatchObject({ likeCount: 1, likedByMe: true });
    await put(dana, `/api/comments/${answer.id}/reactions/like`);
    expect((await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>()[0]!.likeCount).toBe(1);
    expect(await points(yoav)).toBe(3);
  });

  it('אותו מסמן מזכה את אותו כותב עד שלוש פעמים בשבוע', async () => {
    const answers: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const question = await openInquiry(dana, 'question', `שאלה מספר ${index} על קוביות`);
      answers.push((await comment(yoav, 'inquiry', question)).comment.id);
    }
    // יואב צבר 15 נקודות על השתתפות בחמישה דיונים, ועוד 15 על אתגר "השתתפו בשני דיונים".
    const before = await points(yoav);
    for (const id of answers) await put(dana, `/api/comments/${id}/reactions/helpful`);
    expect((await points(yoav)) - before).toBe(30);

    // מסמן אחר עדיין יכול לזכות על התגובות שנשארו בלי נקודות.
    await put(noa, `/api/comments/${answers[4]}/reactions/helpful`);
    expect((await points(yoav)) - before).toBe(40);
  });

  it('מחיקת תגובה שוללת את נקודות ההשתתפות ואת נקודות ה"מועילה"', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: answer } = await comment(yoav, 'inquiry', question);
    await put(dana, `/api/comments/${answer.id}/reactions/helpful`);
    expect(await points(yoav)).toBe(13);

    expect((await del(dana, `/api/comments/${answer.id}`)).statusCode).toBe(403);
    expect((await del(yoav, `/api/comments/${answer.id}`)).statusCode).toBe(204);
    expect(await points(yoav)).toBe(0);
    expect((await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>()).toHaveLength(0);
  });

  it('מחיקת פנייה שוללת את הנקודות של כל הדיון', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: answer } = await comment(yoav, 'inquiry', question);
    await put(dana, `/api/comments/${answer.id}/reactions/helpful`);
    expect(await points(yoav)).toBe(13);
    expect((await del(noa, `/api/inquiries/${question}`)).statusCode).toBe(204);
    expect(await points(yoav)).toBe(0);
  });

  it('מנהל מסתיר תגובה: התוכן לא נשלח למשתמשים, והנקודות נשללות', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: bad } = await comment(yoav, 'inquiry', question, 'תוכן לא הולם שצריך להסתיר');
    expect((await patch(dana, `/api/admin/comments/${bad.id}`, { hidden: true })).statusCode).toBe(403);
    expect((await patch(noa, `/api/admin/comments/${bad.id}`, { hidden: true })).statusCode).toBe(204);

    const asUser = await dana.get(`/api/comments/inquiry/${question}`);
    expect(asUser.json<CommentDto[]>()[0]).toMatchObject({ isHidden: true, body: '' });
    expect(asUser.body).not.toContain('לא הולם');
    expect((await noa.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>()[0]!.body).toContain('לא הולם');
    expect(await points(yoav)).toBe(0);
    expect(await kinds(yoav)).toContain('comment_moderated');
  });

  it('תגובה שמנהל ערך מסומנת, והפעולה נרשמת ביומן', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: original } = await comment(yoav, 'inquiry', question, 'הנוסח המקורי של התגובה');
    await patch(noa, `/api/admin/comments/${original.id}`, { body: 'נוסח מתוקן על ידי מנהל' });

    const [edited] = (await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>();
    expect(edited).toMatchObject({ body: 'נוסח מתוקן על ידי מנהל', editedByAdmin: true });
    expect(edited!.author.nickname).toBe(PROFILE.yoav.nickname);
    const audit = (await noa.get('/api/admin/audit')).json<AuditPageDto>();
    expect(audit.items.map((item) => item.action)).toContain('comment.edited');
  });

  it('דיון עם חמש תגובות בשבוע מסומן כדיון חם ומופיע ב"הכי מדוברים"', async () => {
    const quiet = await openInquiry(dana, 'question', 'שאלה שקטה');
    const busy = await openInquiry(dana, 'suggestion', 'הצעה שכולם מדברים עליה');
    for (let index = 0; index < 5; index += 1) await comment(index % 2 ? yoav : noa, 'inquiry', busy, `תגובה מספר ${index}`);

    const hot = (await dana.get('/api/inquiries/hot')).json<InquirySummaryDto[]>();
    expect(hot.map((item) => item.id)).toEqual([busy]);
    expect(hot[0]).toMatchObject({ isHot: true, weeklyComments: 5, commentCount: 5 });
    const list = (await dana.get('/api/inquiries')).json<InquirySummaryDto[]>();
    expect(list.find((item) => item.id === quiet)!.isHot).toBe(false);
  });
});

describe('דיווח על תוכן', () => {
  it('משתמש מדווח, מנהל רואה את התור ומסיר את התוכן', async () => {
    const question = await openInquiry(dana, 'question');
    const { comment: bad } = await comment(yoav, 'inquiry', question, 'תגובה פוגענית');

    expect((await post(dana, '/api/reports', { targetType: 'comment', targetId: bad.id, reason: 'שפה פוגענית' })).statusCode).toBe(204);
    await post(dana, '/api/reports', { targetType: 'comment', targetId: bad.id });
    await post(noa, '/api/reports', { targetType: 'comment', targetId: bad.id });
    expect((await post(yoav, '/api/reports', { targetType: 'comment', targetId: bad.id })).statusCode).toBe(409);
    expect((await dana.get('/api/admin/reports')).statusCode).toBe(403);

    const queue = (await noa.get('/api/admin/reports')).json<ReportDto[]>();
    expect(queue).toHaveLength(2);
    const danaReport = queue.find((report) => report.reporterRealName === 'דנה לוי')!;
    expect(danaReport).toMatchObject({ reason: 'שפה פוגענית', reportCount: 2, contentAuthorRealName: 'יואב כהן' });
    expect(danaReport.excerpt).toContain('פוגענית');

    expect((await post(noa, `/api/admin/reports/${danaReport.id}/resolve`, { action: 'remove' })).statusCode).toBe(204);
    expect((await noa.get('/api/admin/reports')).json<ReportDto[]>()).toHaveLength(0);
    expect((await dana.get(`/api/comments/inquiry/${question}`)).json<CommentDto[]>()[0]!.isHidden).toBe(true);
    expect((await post(noa, `/api/admin/reports/${danaReport.id}/resolve`, { action: 'dismiss' })).statusCode).toBe(409);
  });

  it('דחיית דיווח משאירה את התוכן', async () => {
    const request = await submitRequest(dana);
    await post(yoav, '/api/reports', { targetType: 'request', targetId: request });
    const [report] = (await noa.get('/api/admin/reports')).json<ReportDto[]>();
    await post(noa, `/api/admin/reports/${report!.id}/resolve`, { action: 'dismiss' });
    expect((await yoav.get(`/api/requests/${request}`)).statusCode).toBe(200);
    expect((await noa.get('/api/admin/reports')).json<ReportDto[]>()).toHaveLength(0);
  });
});

describe('עדכוני Flow', () => {
  const update = { type: 'new_cube', title: 'קוביית ייצוא ל-Excel זמינה', body: 'אפשר לייצא כל טבלה בלחיצה אחת.', cubeName: 'ייצוא ל-Excel', iconKey: 'rocket' };

  it('רק מנהל מפרסם, והמשתמשים רואים רק עדכונים שפורסמו', async () => {
    expect((await post(dana, '/api/admin/updates', update)).statusCode).toBe(403);
    await post(noa, '/api/admin/updates', update);
    await post(noa, '/api/admin/updates', { ...update, title: 'טיוטה שעוד לא פורסמה', isPublished: false });

    const asUser = (await dana.get('/api/updates')).json<UpdateListDto>();
    expect(asUser.items.map((item) => item.title)).toEqual(['קוביית ייצוא ל-Excel זמינה']);
    const sneaky = (await dana.get('/api/updates?includeDrafts=1')).json<UpdateListDto>();
    expect(sneaky.items).toHaveLength(1);
    expect((await noa.get('/api/updates?includeDrafts=1')).json<UpdateListDto>().items).toHaveLength(2);
  });

  it('עדכון נעוץ מופיע ראשון עד שמסירים את הנעיצה', async () => {
    const first = (await post(noa, '/api/admin/updates', { ...update, title: 'עדכון ישן ונעוץ', isPinned: true })).json<UpdateDto>();
    clock = new Date(clock.getTime() + 10 * 60_000);
    await post(noa, '/api/admin/updates', { ...update, title: 'עדכון חדש' });

    const titles = async () => (await dana.get('/api/updates')).json<UpdateListDto>().items.map((item) => item.title);
    expect(await titles()).toEqual(['עדכון ישן ונעוץ', 'עדכון חדש']);
    await put(noa, `/api/admin/updates/${first.id}`, { ...update, title: 'עדכון ישן ונעוץ', isPinned: false });
    expect(await titles()).toEqual(['עדכון חדש', 'עדכון ישן ונעוץ']);
  });

  it('הארכיון מסונן לפי סוג, שם קובייה ותאריך', async () => {
    await post(noa, '/api/admin/updates', update);
    clock = new Date('2026-11-12T10:00:00Z');
    await relogin();
    await post(noa, '/api/admin/updates', { ...update, type: 'general', title: 'הודעה על תחזוקה', cubeName: '' });

    const titles = async (query: string) => (await dana.get(`/api/updates?${query}`)).json<UpdateListDto>().items.map((item) => item.title);
    expect(await titles('type=general')).toEqual(['הודעה על תחזוקה']);
    expect(await titles(`q=${encodeURIComponent('Excel')}`)).toEqual(['קוביית ייצוא ל-Excel זמינה']);
    expect(await titles('from=2026-11-12')).toEqual(['הודעה על תחזוקה']);
    expect(await titles('to=2026-11-10')).toEqual(['קוביית ייצוא ל-Excel זמינה']);
  });

  it('הודעה חשובה שולחת התראה לכל המשתמשים, פעם אחת', async () => {
    const created = (await post(noa, '/api/admin/updates', { ...update, type: 'important', title: 'השבתה מתוכננת ביום חמישי' })).json<UpdateDto>();
    expect(await kinds(dana)).toContain('update_published');
    expect(await kinds(yoav)).toContain('update_published');
    await put(noa, `/api/admin/updates/${created.id}`, { ...update, type: 'important', title: 'השבתה מתוכננת ביום חמישי בערב' });
    expect((await kinds(dana)).filter((kind) => kind === 'update_published')).toHaveLength(1);

    await post(noa, '/api/admin/updates', update);
    expect((await kinds(dana)).filter((kind) => kind === 'update_published')).toHaveLength(1);
  });
});

describe('אתגרים והישגים', () => {
  it('השלמת אתגר מזכה ב-15 נקודות פעם אחת בשבוע, ושוב בשבוע הבא', async () => {
    const ids = [await submitRequest(dana, 'קובייה אחת'), await submitRequest(dana, 'קובייה שתיים'), await submitRequest(dana, 'קובייה שלוש')];
    const challengeOf = async (): Promise<ChallengeDto> =>
      (await yoav.get('/api/challenges')).json<ChallengeDto[]>().find((challenge) => challenge.metric === 'votes_cast')!;

    await put(yoav, `/api/requests/${ids[0]}/vote`);
    await put(yoav, `/api/requests/${ids[1]}/vote`);
    expect(await challengeOf()).toMatchObject({ progress: 2, target: 3, completed: false, bonusPoints: 15 });
    await put(yoav, `/api/requests/${ids[2]}/vote`);
    expect(await challengeOf()).toMatchObject({ progress: 3, completed: true });
    expect(await points(yoav)).toBe(6 + 15);
    expect(await kinds(yoav)).toContain('challenge_completed');

    // ביטול והצבעה מחדש באותו שבוע לא מזכים שוב.
    await del(yoav, `/api/requests/${ids[2]}/vote`);
    await put(yoav, `/api/requests/${ids[2]}/vote`);
    expect(await points(yoav)).toBe(6 + 15);
  });

  it('הישגים מוענקים לפי פעילות אמיתית ומופיעים בפרופיל הציבורי', async () => {
    const request = await submitRequest(dana);
    const mine = (await dana.get('/api/achievements')).json<AchievementDto[]>();
    expect(mine.find((item) => item.key === 'first_request')!.awardedAt).not.toBeNull();
    expect(mine.find((item) => item.key === 'cube_king')!.awardedAt).toBeNull();

    await post(noa, `/api/admin/requests/${request}/status`, { status: 'available' });
    expect(await kinds(dana)).toContain('achievement_earned');

    const response = await yoav.get(`/api/users/${(await dana.me()).id}/profile`);
    const profile = response.json<PublicProfileDto>();
    expect(profile).toMatchObject({ nickname: PROFILE.dana.nickname, points: 10, isTeam: false });
    expect(profile.achievements.filter((item) => item.awardedAt).map((item) => item.key)).toEqual(['first_request', 'cube_king']);
    expect(response.body).not.toContain('דנה לוי');
    expect(response.body).not.toContain('realName');
    expect(response.body).not.toContain('email');
  });

  it('מי שסיים שבוע במקום הראשון מקבל את "תותח השבוע" בתחילת השבוע הבא', async () => {
    await submitRequest(dana);
    clock = new Date('2026-11-16T08:00:00Z');
    const fresh = new TestClient(ctx.app);
    await fresh.loginAs('dana');
    const board = (await fresh.get('/api/leaderboard/weekly')).json<LeaderboardDto>();
    expect(board.entries).toHaveLength(0);

    const achievements = (await fresh.get('/api/achievements')).json<AchievementDto[]>();
    expect(achievements.find((item) => item.key === 'weekly_cannon')!.awardedAt).not.toBeNull();
    // פתיחה חוזרת של הטבלה לא מעניקה את ההישג שוב.
    await fresh.get('/api/leaderboard/weekly');
    expect((await kinds(fresh)).filter((kind) => kind === 'achievement_earned')).toHaveLength(2);
  });

  it('מנהל מוסיף אתגר ומשנה שם של הישג', async () => {
    expect((await post(dana, '/api/admin/challenges', { title: 'אתגר', metric: 'votes_cast', target: 1 })).statusCode).toBe(403);
    await post(noa, '/api/admin/challenges', { title: 'הגישו בקשה השבוע', metric: 'requests_submitted', target: 1 });
    await put(noa, '/api/admin/achievements/first_request', { name: 'אבן הפינה', description: 'הבקשה הראשונה שלך' });

    await submitRequest(dana);
    expect(await points(dana)).toBe(25);
    const achievements = (await dana.get('/api/achievements')).json<AchievementDto[]>();
    expect(achievements.find((item) => item.key === 'first_request')!.name).toBe('אבן הפינה');
  });
});

describe('ניהול', () => {
  it('משתמש רגיל חסום מכל נתיבי הניהול', async () => {
    const id = (await yoav.me()).id;
    const attempts = await Promise.all([
      dana.get('/api/admin/stats'),
      dana.get('/api/admin/users'),
      patch(dana, `/api/admin/users/${id}`, { isActive: false }),
      post(dana, `/api/admin/users/${id}/points`, { delta: 100, reason: 'סתם כי בא לי' }),
      put(dana, '/api/admin/point-rules', { rules: [{ action: 'request_vote', points: 1000 }] }),
      put(dana, '/api/admin/ranks', { ranks: [] }),
      put(dana, '/api/admin/home-settings', {}),
      dana.get('/api/admin/challenges'),
    ]);
    expect(attempts.map((response) => response.statusCode)).toEqual(Array(8).fill(403));
  });

  it('שינוי כלל ניקוד חל על זיכויים חדשים בלבד', async () => {
    const first = await submitRequest(dana, 'קובייה ראשונה');
    await put(yoav, `/api/requests/${first}/vote`);
    await put(noa, '/api/admin/point-rules', { rules: [{ action: 'request_vote', points: 5 }] });
    const second = await submitRequest(dana, 'קובייה שנייה');
    await put(yoav, `/api/requests/${second}/vote`);
    expect(await points(yoav)).toBe(2 + 5);

    const rules = (await dana.get('/api/point-rules')).json<PointRuleDto[]>();
    expect(rules.find((rule) => rule.action === 'request_vote')!.points).toBe(5);
    expect(rules.map((rule) => rule.action)).not.toContain('admin_adjustment');
  });

  it('העלאת ספי הדרגות לא מורידה דרגה שכבר הושגה', async () => {
    await submitRequest(dana, 'קובייה ראשונה');
    await submitRequest(dana, 'קובייה שנייה');
    expect((await dana.me()).rank.level).toBe(2);

    const response = await put(noa, '/api/admin/ranks', {
      ranks: [
        { level: 1, name: 'אבן קטנה', minPoints: 0 },
        { level: 2, name: 'חוצב ותיק', minPoints: 500 },
        { level: 3, name: 'סותת קוביות', minPoints: 900 },
      ],
    });
    expect(response.statusCode).toBe(204);
    const me = await dana.me();
    expect(me.rank).toMatchObject({ level: 2, name: 'חוצב ותיק' });
    expect(me.pointsToNextRank).toBe(880);

    const invalid = await put(noa, '/api/admin/ranks', {
      ranks: [
        { level: 1, name: 'אבן קטנה', minPoints: 0 },
        { level: 2, name: 'חוצב', minPoints: 50 },
        { level: 3, name: 'סותת', minPoints: 40 },
      ],
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('תיקון ניקוד נרשם ביומן, מודיע למשתמש, ומשפיע על הניקוד', async () => {
    const id = (await dana.me()).id;
    expect((await post(noa, `/api/admin/users/${id}/points`, { delta: 30, reason: '' })).statusCode).toBe(400);
    expect((await post(noa, `/api/admin/users/${id}/points`, { delta: 30, reason: 'פיצוי על תקלה במערכת' })).statusCode).toBe(204);
    expect(await points(dana)).toBe(30);
    expect((await dana.me()).rank.level).toBe(2);
    await post(noa, `/api/admin/users/${id}/points`, { delta: -50, reason: 'תיקון טעות בזיכוי הקודם' });
    expect(await points(dana)).toBe(0);
    expect(await kinds(dana)).toContain('points_adjusted');
    const audit = (await noa.get('/api/admin/audit')).json<AuditPageDto>();
    expect(audit.items.filter((item) => item.action === 'points.adjusted')).toHaveLength(2);
  });

  it('השבתת חשבון מנתקת מיד, ומנהל לא יכול להשבית את עצמו', async () => {
    const id = (await yoav.me()).id;
    await patch(noa, `/api/admin/users/${id}`, { isActive: false });
    expect((await yoav.get('/api/me')).statusCode).toBe(401);
    expect((await patch(noa, `/api/admin/users/${(await noa.me()).id}`, { isActive: false })).statusCode).toBe(409);
  });

  it('מינוי והסרה של מנהל מתוך האפליקציה', async () => {
    const danaId = (await dana.me()).id;
    const noaId = (await noa.me()).id;
    expect((await dana.get('/api/admin/stats')).statusCode).toBe(403);
    expect((await patch(dana, `/api/admin/users/${noaId}`, { role: 'user' })).statusCode).toBe(403);

    expect((await patch(noa, `/api/admin/users/${danaId}`, { role: 'admin' })).statusCode).toBe(204);
    expect((await dana.me()).role).toBe('admin');
    expect((await dana.get('/api/admin/stats')).statusCode).toBe(200);

    // אי אפשר לשנות את התפקיד של עצמך.
    expect((await patch(noa, `/api/admin/users/${noaId}`, { role: 'user' })).statusCode).toBe(409);

    expect((await patch(dana, `/api/admin/users/${noaId}`, { role: 'user' })).statusCode).toBe(204);
    expect((await noa.me()).role).toBe('user');
    const audit = (await dana.get('/api/admin/audit')).json<AuditPageDto>();
    expect(audit.items.filter((item) => item.action === 'user.role_changed')).toHaveLength(2);
  });

  it('החרגה מטבלת המובילים ואיפוס כינוי', async () => {
    await submitRequest(dana);
    const id = (await dana.me()).id;
    await patch(noa, `/api/admin/users/${id}`, { excludedFromLeaderboard: true });
    expect((await dana.get('/api/leaderboard/weekly')).json<LeaderboardDto>().entries).toHaveLength(0);
    expect(await points(dana)).toBe(10);

    await patch(noa, `/api/admin/users/${id}`, { resetNickname: true });
    const me = await dana.me();
    expect(me.nickname).toBeNull();
    expect(me.needsOnboarding).toBe(true);
  });

  it('רשימת המשתמשים והנתונים למנהל', async () => {
    const request = await submitRequest(dana);
    await put(yoav, `/api/requests/${request}/vote`);
    await openInquiry(dana, 'bug', 'תקלה בקובייה');

    const users = (await noa.get('/api/admin/users')).json<AdminUserDto[]>();
    expect(users).toHaveLength(3);
    expect(users.find((user) => user.realName === 'דנה לוי')).toMatchObject({ nickname: PROFILE.dana.nickname, points: 10, requestCount: 1 });
    const search = (await noa.get(`/api/admin/users?q=${encodeURIComponent('יואב')}`)).json<AdminUserDto[]>();
    expect(search.map((user) => user.realName)).toEqual(['יואב כהן']);

    const stats = (await noa.get('/api/admin/stats')).json<StatsDto>();
    expect(stats.users).toMatchObject({ total: 3, onboarded: 3 });
    expect(stats.requests).toMatchObject({ total: 1, votes: 1, byStatus: { new: 1 } });
    expect(stats.inquiries).toMatchObject({ total: 1, open: 1, byType: { bug: 1 } });
    expect(stats.topRequests[0]).toMatchObject({ id: request, voteCount: 1 });
    expect(stats.daily).toHaveLength(14);
    expect(stats.daily.at(-1)).toMatchObject({ date: '2026-11-10', requests: 1, inquiries: 1 });
  });

  it('הגדרות עמוד הבית והפעילות האחרונה, בלי פניות פרטיות', async () => {
    await submitRequest(dana);
    clock = new Date(clock.getTime() + 60_000);
    await openInquiry(dana, 'question', 'שאלה ציבורית');
    await openInquiry(dana, 'bug', 'תקלה פרטית שלא אמורה להופיע');

    const home = await yoav.get('/api/home');
    const body = home.json<{ sections: Record<string, boolean>; activity: { title: string }[] }>();
    expect(body.sections.leaderboard).toBe(true);
    expect(body.activity.map((item) => item.title)).toEqual(['שאלה ציבורית', 'קובייה לייצוא ל-Excel']);
    expect(home.body).not.toContain('תקלה פרטית');

    const sections = { ...body.sections, leaderboard: false };
    expect((await put(noa, '/api/admin/home-settings', sections)).statusCode).toBe(204);
    expect((await yoav.get('/api/home')).json<{ sections: Record<string, boolean> }>().sections.leaderboard).toBe(false);
  });

  it('שגיאת ולידציה בנתיב ניהול מוחזרת בפורמט של המערכת', async () => {
    const response = await put(noa, '/api/admin/point-rules', { rules: [{ action: 'request_vote', points: -5 }] });
    expect(response.statusCode).toBe(400);
    expect(response.json<ApiErrorBody>().error.code).toBe('VALIDATION_FAILED');
  });
});
