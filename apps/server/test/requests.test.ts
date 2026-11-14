import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ApiErrorBody,
  AuditPageDto,
  LeaderboardDto,
  NotificationListDto,
  RequestDetailDto,
  RequestListDto,
  SimilarRequestDto,
  VoteResultDto,
} from '@kotel/shared';
import { pointsLedger } from '../src/db/schema.ts';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

let ctx: TestApp;
let clock: Date;
let dana: TestClient;
let yoav: TestClient;
let noa: TestClient;

const AVATARS = { dana: 'stone-01', yoav: 'stone-02', noa: 'stone-06' } as const;
const NICKNAMES = { dana: 'סותתת', yoav: 'בנאי', noa: 'שומרת הכותל' } as const;

async function join(persona: keyof typeof AVATARS): Promise<TestClient> {
  const client = new TestClient(ctx.app);
  await client.loginAs(persona);
  await client.request({
    method: 'PATCH',
    url: '/api/me/profile',
    payload: { nickname: NICKNAMES[persona], avatarKey: AVATARS[persona] },
  });
  return client;
}

const sample = (overrides: Record<string, string> = {}) => ({
  title: 'קובייה לייצוא ל-Excel',
  description: 'קובייה שמייצאת טבלה לקובץ Excel בלחיצה',
  need: 'היום מעתיקים נתונים ידנית וזה לוקח שעות בכל שבוע',
  ...overrides,
});

async function submit(client: TestClient, overrides: Record<string, string> = {}): Promise<number> {
  const response = await client.request({ method: 'POST', url: '/api/requests', payload: sample(overrides) });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: number }>().id;
}

const points = async (client: TestClient): Promise<number> => (await client.me()).points;
const detail = async (client: TestClient, id: number): Promise<RequestDetailDto> =>
  (await client.get(`/api/requests/${id}`)).json<RequestDetailDto>();
const vote = (client: TestClient, id: number) => client.request({ method: 'PUT', url: `/api/requests/${id}/vote` });
const unvote = (client: TestClient, id: number) => client.request({ method: 'DELETE', url: `/api/requests/${id}/vote` });
const setStatus = (client: TestClient, id: number, status: string, note?: string) =>
  client.request({ method: 'POST', url: `/api/admin/requests/${id}/status`, payload: { status, note } });
const merge = (client: TestClient, id: number, targetId: number) =>
  client.request({ method: 'POST', url: `/api/admin/requests/${id}/merge`, payload: { targetId } });
const notificationsOf = async (client: TestClient): Promise<NotificationListDto> =>
  (await client.get('/api/notifications')).json<NotificationListDto>();

beforeEach(async () => {
  // יום שלישי בצהריים, באמצע השבוע.
  clock = new Date('2026-11-10T10:00:00Z');
  ctx = await createTestApp({ now: () => clock });
  dana = await join('dana');
  yoav = await join('yoav');
  noa = await join('noa');
});
afterEach(async () => {
  await ctx.close();
});

describe('הגשת בקשה', () => {
  it('יוצרת בקשה בסטטוס "חדשה" ומזכה ב-10 נקודות', async () => {
    const response = await dana.request({ method: 'POST', url: '/api/requests', payload: sample() });
    expect(response.json()).toMatchObject({ pointsAwarded: 10 });
    expect(await points(dana)).toBe(10);

    const request = await detail(dana, response.json<{ id: number }>().id);
    expect(request.status).toBe('new');
    expect(request.isMine).toBe(true);
    expect(request.voteCount).toBe(0);
    expect(request.history).toEqual([expect.objectContaining({ from: null, to: 'new' })]);
  });

  it('דורשת את שדה הצורך ומחזירה שגיאה לפי שדה', async () => {
    const response = await dana.request({ method: 'POST', url: '/api/requests', payload: sample({ need: '' }) });
    expect(response.statusCode).toBe(400);
    expect(response.json<ApiErrorBody>().error.fields).toHaveProperty('need');
    expect(await points(dana)).toBe(0);
  });

  it('מגבילה ל-5 בקשות ביממה', async () => {
    for (let index = 0; index < 5; index += 1) {
      await submit(dana, { title: `קובייה מספר ${index}` });
    }
    const sixth = await dana.request({ method: 'POST', url: '/api/requests', payload: sample({ title: 'עוד אחת' }) });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json<ApiErrorBody>().error.code).toBe('LIMIT_REACHED');

    clock = new Date(clock.getTime() + 25 * 3_600_000);
    // אחרי יממה ההתחברות פגה, ולכן המשתמשת מתחברת מחדש.
    dana = new TestClient(ctx.app);
    await dana.loginAs('dana');
    await submit(dana, { title: 'למחרת כבר אפשר' });
  });

  it('דורשת טוקן CSRF', async () => {
    const response = await dana.request({ method: 'POST', url: '/api/requests', payload: sample(), csrf: false });
    expect(response.statusCode).toBe(403);
  });
});

describe('פרטיות המגיש', () => {
  it('משתמש רגיל לא מקבל את זהות המגיש, ומנהל כן', async () => {
    const id = await submit(dana);

    const asUser = await yoav.get(`/api/requests/${id}`);
    expect(asUser.json<RequestDetailDto>().author).toBeUndefined();
    expect(asUser.body).not.toContain('דנה');
    expect(asUser.body).not.toContain(NICKNAMES.dana);
    const listAsUser = await yoav.get('/api/requests');
    expect(listAsUser.body).not.toContain('דנה');
    expect(listAsUser.body).not.toContain('authorId');

    const asAdmin = await detail(noa, id);
    expect(asAdmin.author).toMatchObject({ realName: 'דנה לוי', nickname: NICKNAMES.dana });
  });

  it('גם המגיש עצמו לא מקבל שדה מגיש, רק סימון שהבקשה שלו', async () => {
    const id = await submit(dana);
    const own = await detail(dana, id);
    expect(own.isMine).toBe(true);
    expect(own.author).toBeUndefined();
  });
});

describe('הצבעות', () => {
  it('הצבעה מוסיפה 2 נקודות וביטול מוריד אותן', async () => {
    const id = await submit(dana);

    const voted = (await vote(yoav, id)).json<VoteResultDto>();
    expect(voted).toEqual({ voteCount: 1, hasVoted: true, pointsDelta: 2 });
    expect(await points(yoav)).toBe(2);

    const removed = (await unvote(yoav, id)).json<VoteResultDto>();
    expect(removed).toEqual({ voteCount: 0, hasVoted: false, pointsDelta: -2 });
    expect(await points(yoav)).toBe(0);
  });

  it('הצבעה, ביטול והצבעה חוזרת לא מייצרים נקודות נוספות', async () => {
    const id = await submit(dana);
    for (let round = 0; round < 4; round += 1) {
      await vote(yoav, id);
      await unvote(yoav, id);
    }
    await vote(yoav, id);
    expect(await points(yoav)).toBe(2);
    expect((await detail(yoav, id)).voteCount).toBe(1);
  });

  it('הצבעה כפולה לא נספרת פעמיים', async () => {
    const id = await submit(dana);
    await vote(yoav, id);
    const again = (await vote(yoav, id)).json<VoteResultDto>();
    expect(again).toEqual({ voteCount: 1, hasVoted: true, pointsDelta: 0 });
    expect(await points(yoav)).toBe(2);
  });

  it('שתי הצבעות באותו רגע נספרות כהצבעה אחת', async () => {
    const id = await submit(dana);
    await Promise.all([vote(yoav, id), vote(yoav, id), vote(yoav, id)]);
    expect((await detail(yoav, id)).voteCount).toBe(1);
    expect(await points(yoav)).toBe(2);
  });

  it('אי אפשר להצביע על בקשה של עצמך', async () => {
    const id = await submit(dana);
    const response = await vote(dana, id);
    expect(response.statusCode).toBe(409);
    expect(await points(dana)).toBe(10);
    expect((await detail(dana, id)).canVote).toBe(false);
  });

  it('אי אפשר להצביע אחרי שהבקשה נדחתה או שהקובייה זמינה', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'available');
    expect((await vote(yoav, id)).statusCode).toBe(409);
    expect((await detail(yoav, id)).canVote).toBe(false);
  });

  it('הרשימה מסמנת על מה המשתמש הצביע', async () => {
    const first = await submit(dana);
    await submit(dana, { title: 'קובייה לשליחת מיילים' });
    await vote(yoav, first);
    const list = (await yoav.get('/api/requests?sort=top')).json<RequestListDto>();
    expect(list.total).toBe(2);
    expect(list.items[0]).toMatchObject({ id: first, hasVoted: true, voteCount: 1 });
    expect(list.items[1]).toMatchObject({ hasVoted: false, voteCount: 0 });
  });
});

describe('רשימה, סינון וחיפוש', () => {
  it('ממיינת לפי הצבעות או לפי תאריך, ומסננת לפי סטטוס ולפי "שלי"', async () => {
    const old = await submit(dana, { title: 'קובייה ותיקה' });
    clock = new Date(clock.getTime() + 60_000);
    const fresh = await submit(yoav, { title: 'קובייה טרייה' });
    await vote(noa, old);
    await setStatus(noa, fresh, 'reviewing');

    const top = (await dana.get('/api/requests?sort=top')).json<RequestListDto>();
    expect(top.items.map((item) => item.id)).toEqual([old, fresh]);
    const newest = (await dana.get('/api/requests?sort=new')).json<RequestListDto>();
    expect(newest.items.map((item) => item.id)).toEqual([fresh, old]);

    const reviewing = (await dana.get('/api/requests?status=reviewing')).json<RequestListDto>();
    expect(reviewing.items.map((item) => item.id)).toEqual([fresh]);
    const mine = (await dana.get('/api/requests?mine=1')).json<RequestListDto>();
    expect(mine.items.map((item) => item.id)).toEqual([old]);
  });

  it('מחפשת בשם ובתיאור, ותווי % ו-_ לא מתנהגים כתווים כלליים', async () => {
    await submit(dana, { title: 'קובייה לייצוא דוחות' });
    await submit(yoav, { title: 'קובייה לשליחת מיילים', description: 'שולחת מייל עם קובץ מצורף לרשימת נמענים' });

    const byTitle = (await dana.get(`/api/requests?q=${encodeURIComponent('דוחות')}`)).json<RequestListDto>();
    expect(byTitle.items).toHaveLength(1);
    const byDescription = (await dana.get(`/api/requests?q=${encodeURIComponent('נמענים')}`)).json<RequestListDto>();
    expect(byDescription.items).toHaveLength(1);
    const wildcard = (await dana.get(`/api/requests?q=${encodeURIComponent('%')}`)).json<RequestListDto>();
    expect(wildcard.items).toHaveLength(0);
  });

  it('מציעה בקשות דומות בזמן ההגשה', async () => {
    const id = await submit(dana, { title: 'קובייה לייצוא ל-Excel' });
    await submit(yoav, { title: 'חיבור למערכת כוח אדם' });

    const similar = (await yoav.get(`/api/requests/similar?title=${encodeURIComponent('ייצוא לאקסל Excel')}`)).json<
      SimilarRequestDto[]
    >();
    expect(similar.map((item) => item.id)).toContain(id);
    expect(similar).toHaveLength(1);

    const none = (await yoav.get(`/api/requests/similar?title=${encodeURIComponent('משהו אחר לגמרי')}`)).json<
      SimilarRequestDto[]
    >();
    expect(none).toHaveLength(0);
  });
});

describe('עריכה', () => {
  it('המגיש עורך את הבקשה שלו, והגרסה הקודמת נשמרת למנהל', async () => {
    const id = await submit(dana);
    const response = await dana.request({
      method: 'PATCH',
      url: `/api/requests/${id}`,
      payload: sample({ title: 'קובייה לייצוא ל-Excel ול-CSV' }),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<RequestDetailDto>().title).toBe('קובייה לייצוא ל-Excel ול-CSV');

    expect((await detail(dana, id)).revisions).toBeUndefined();
    const asAdmin = await detail(noa, id);
    expect(asAdmin.revisions).toHaveLength(1);
    expect(asAdmin.revisions![0]).toMatchObject({ editedByAdmin: false, before: { title: 'קובייה לייצוא ל-Excel' } });
  });

  it('משתמש אחר לא יכול לערוך', async () => {
    const id = await submit(dana);
    const response = await yoav.request({ method: 'PATCH', url: `/api/requests/${id}`, payload: sample({ title: 'נחטף' }) });
    expect(response.statusCode).toBe(403);
    expect((await detail(dana, id)).title).toBe('קובייה לייצוא ל-Excel');
  });

  it('אחרי אישור לפיתוח המגיש כבר לא עורך, ומנהל כן', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'approved');
    expect((await detail(dana, id)).canEdit).toBe(false);
    const byAuthor = await dana.request({ method: 'PATCH', url: `/api/requests/${id}`, payload: sample({ title: 'שינוי מאוחר' }) });
    expect(byAuthor.statusCode).toBe(409);

    const byAdmin = await noa.request({ method: 'PATCH', url: `/api/requests/${id}`, payload: sample({ title: 'ניסוח של מנהל' }) });
    expect(byAdmin.statusCode).toBe(200);
    const asAdmin = await detail(noa, id);
    expect(asAdmin.revisions![0]!.editedByAdmin).toBe(true);
  });
});

describe('מחיקה', () => {
  it('מחיקה שוללת את נקודות המגיש ואת נקודות המצביעים', async () => {
    const id = await submit(dana);
    await vote(yoav, id);
    await vote(noa, id);
    expect(await points(dana)).toBe(10);

    const response = await dana.request({ method: 'DELETE', url: `/api/requests/${id}` });
    expect(response.statusCode).toBe(204);
    expect(await points(dana)).toBe(0);
    expect(await points(yoav)).toBe(0);
    expect(await points(noa)).toBe(0);

    expect((await dana.get(`/api/requests/${id}`)).statusCode).toBe(404);
    expect((await dana.get('/api/requests')).json<RequestListDto>().total).toBe(0);
  });

  it('המגיש מוחק רק בסטטוס "חדשה"', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'reviewing');
    expect((await detail(dana, id)).canDelete).toBe(false);
    expect((await dana.request({ method: 'DELETE', url: `/api/requests/${id}` })).statusCode).toBe(409);
    expect(await points(dana)).toBe(10);
  });

  it('משתמש אחר לא יכול למחוק', async () => {
    const id = await submit(dana);
    expect((await yoav.request({ method: 'DELETE', url: `/api/requests/${id}` })).statusCode).toBe(403);
  });

  it('מחיקה על ידי מנהל שולחת התראה למגיש ונרשמת ביומן', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'in_development');
    expect((await noa.request({ method: 'DELETE', url: `/api/requests/${id}` })).statusCode).toBe(204);

    const inbox = await notificationsOf(dana);
    expect(inbox.items.map((item) => item.payload.kind)).toContain('request_removed');
    const audit = (await noa.get('/api/admin/audit')).json<AuditPageDto>();
    expect(audit.items.map((item) => item.action)).toContain('request.deleted');
  });
});

describe('שינוי סטטוס', () => {
  it('משתמש רגיל לא יכול לשנות סטטוס', async () => {
    const id = await submit(dana);
    expect((await setStatus(dana, id, 'approved')).statusCode).toBe(403);
    expect((await detail(dana, id)).status).toBe('new');
  });

  it('דחייה בלי הסבר נדחית', async () => {
    const id = await submit(dana);
    const response = await setStatus(noa, id, 'rejected');
    expect(response.statusCode).toBe(400);
    expect(response.json<ApiErrorBody>().error.fields).toHaveProperty('note');
  });

  it('שינוי סטטוס נשמר בהיסטוריה ושולח התראה למגיש ולמצביעים', async () => {
    const id = await submit(dana);
    await vote(yoav, id);
    const response = await setStatus(noa, id, 'rejected', 'כבר קיימת קובייה שעושה את זה');
    expect(response.statusCode).toBe(200);

    const request = await detail(dana, id);
    expect(request.status).toBe('rejected');
    expect(request.statusNote).toBe('כבר קיימת קובייה שעושה את זה');
    expect(request.history.map((entry) => entry.to)).toEqual(['new', 'rejected']);

    const authorInbox = await notificationsOf(dana);
    // שתי התראות: שינוי הסטטוס, וההישג "האבן הראשונה" שהתקבל בהגשה.
    expect(authorInbox.unreadCount).toBe(2);
    expect(authorInbox.items[0]!.payload).toMatchObject({ kind: 'request_status_changed', status: 'rejected', isAuthor: true });
    const voterInbox = await notificationsOf(yoav);
    expect(voterInbox.items[0]!.payload).toMatchObject({ kind: 'request_status_changed', requestId: id, isAuthor: false });
    expect((await notificationsOf(noa)).items).toHaveLength(0);
  });

  it('ההיסטוריה שהמשתמש רואה לא חושפת איזה מנהל שינה', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'reviewing');
    const response = await dana.get(`/api/requests/${id}`);
    expect(response.body).not.toContain('נועה');
    expect(response.body).not.toContain('changedBy');
  });

  it('סימון ההתראות כנקראו מאפס את המונה', async () => {
    const id = await submit(dana);
    await setStatus(noa, id, 'reviewing');
    await setStatus(noa, id, 'approved');
    // שני שינויי סטטוס וההישג על הבקשה הראשונה.
    expect((await notificationsOf(dana)).unreadCount).toBe(3);
    await dana.request({ method: 'POST', url: '/api/notifications/read-all' });
    const inbox = await notificationsOf(dana);
    expect(inbox.unreadCount).toBe(0);
    expect(inbox.items.every((item) => item.read)).toBe(true);
  });
});

describe('איחוד בקשות כפולות', () => {
  it('ההצבעות עוברות לבקשת היעד, ומי שהצביע על שתיהן נספר פעם אחת', async () => {
    const target = await submit(dana, { title: 'קובייה לייצוא ל-Excel' });
    const duplicate = await submit(yoav, { title: 'ייצוא לאקסל' });
    await vote(noa, target);
    await vote(noa, duplicate);
    await vote(dana, duplicate);
    expect(await points(noa)).toBe(4);
    expect(await points(dana)).toBe(12);

    expect((await merge(noa, duplicate, target)).statusCode).toBe(204);

    const merged = await detail(yoav, target);
    // נועה הצביעה על שתיהן ונספרת פעם אחת. דנה היא המגישה של היעד ולא נספרת כמצביעה.
    expect(merged.voteCount).toBe(1);
    expect(await points(noa)).toBe(2);
    expect(await points(dana)).toBe(10);
    // יואב הגיש את הכפולה בתום לב ושומר את הנקודות.
    expect(await points(yoav)).toBe(10);
  });

  it('הצבעה שעוברת לבקשת היעד שומרת את הנקודות שלה', async () => {
    const target = await submit(dana);
    const duplicate = await submit(yoav, { title: 'ייצוא לאקסל' });
    await vote(noa, duplicate);
    await merge(noa, duplicate, target);

    expect((await detail(noa, target)).voteCount).toBe(1);
    expect((await detail(noa, target)).hasVoted).toBe(true);
    expect(await points(noa)).toBe(2);
    // ביטול ההצבעה אחרי האיחוד מוריד את הנקודות, כמו בכל הצבעה.
    await unvote(noa, target);
    expect(await points(noa)).toBe(0);
  });

  it('אם אותו משתמש הגיש את שתי הבקשות, הנקודות של הכפולה נשללות', async () => {
    const target = await submit(dana);
    const duplicate = await submit(dana, { title: 'ייצוא לאקסל שוב' });
    expect(await points(dana)).toBe(20);
    await merge(noa, duplicate, target);
    expect(await points(dana)).toBe(10);
  });

  it('הכפולה נעלמת מהרשימה ומפנה לבקשת היעד, והמעורבים מקבלים התראה', async () => {
    const target = await submit(dana);
    const duplicate = await submit(yoav, { title: 'ייצוא לאקסל' });
    await merge(noa, duplicate, target);

    const list = (await dana.get('/api/requests')).json<RequestListDto>();
    expect(list.items.map((item) => item.id)).toEqual([target]);
    const source = await detail(yoav, duplicate);
    expect(source.mergedIntoId).toBe(target);
    expect(source.canVote).toBe(false);
    expect(source.canEdit).toBe(false);

    const inbox = await notificationsOf(yoav);
    expect(inbox.items[0]!.payload).toMatchObject({ kind: 'request_merged', targetId: target });
  });

  it('משתמש רגיל לא יכול לאחד, ואי אפשר לאחד לבקשה שלא קיימת או לעצמה', async () => {
    const target = await submit(dana);
    const duplicate = await submit(yoav, { title: 'ייצוא לאקסל' });
    expect((await merge(dana, duplicate, target)).statusCode).toBe(403);
    expect((await merge(noa, duplicate, 9999)).statusCode).toBe(400);
    expect((await merge(noa, duplicate, duplicate)).statusCode).toBe(409);
    await merge(noa, duplicate, target);
    expect((await merge(noa, duplicate, target)).statusCode).toBe(409);
  });
});

describe('דרגות', () => {
  it('חציית סף מעלה דרגה ושולחת התראה, והדרגה לא יורדת כשהנקודות נשללות', async () => {
    const first = await submit(dana, { title: 'קובייה ראשונה' });
    expect((await dana.me()).rank.level).toBe(1);
    await submit(dana, { title: 'קובייה שנייה' });

    const me = await dana.me();
    expect(me.points).toBe(20);
    expect(me.rank).toMatchObject({ level: 2, name: 'חוצב מתחיל' });
    const inbox = await notificationsOf(dana);
    expect(inbox.items[0]!.payload).toEqual({ kind: 'rank_up', level: 2, name: 'חוצב מתחיל' });

    await dana.request({ method: 'DELETE', url: `/api/requests/${first}` });
    const after = await dana.me();
    expect(after.points).toBe(10);
    expect(after.rank.level).toBe(2);
  });
});

describe('מובילי השבוע', () => {
  it('מדרגת לפי נקודות השבוע, עם כינויים בלבד', async () => {
    const id = await submit(dana);
    await vote(yoav, id);

    const response = await yoav.get('/api/leaderboard/weekly');
    const board = response.json<LeaderboardDto>();
    expect(board.entries.map((entry) => [entry.nickname, entry.weeklyPoints])).toEqual([
      [NICKNAMES.dana, 10],
      [NICKNAMES.yoav, 2],
    ]);
    expect(board.entries[0]).toMatchObject({ position: 1, rankName: 'אבן קטנה', avatarKey: AVATARS.dana });
    expect(board.myWeeklyPoints).toBe(2);
    expect(board.weekStart).toBe('2026-11-07T22:00:00.000Z');
    expect(response.body).not.toContain('דנה לוי');
    expect(response.body).not.toContain('realName');
  });

  it('מתאפסת ביום ראשון, והניקוד המצטבר נשאר', async () => {
    await submit(dana);
    // יום ראשון 15.11.2026 בשעה 00:30 שעון ישראל.
    clock = new Date('2026-11-14T22:30:00Z');
    dana = new TestClient(ctx.app);
    await dana.loginAs('dana');
    const board = (await dana.get('/api/leaderboard/weekly')).json<LeaderboardDto>();
    expect(board.entries).toHaveLength(0);
    expect(board.myWeeklyPoints).toBe(0);
    expect(await points(dana)).toBe(10);
  });
});

describe('יומן הניקוד', () => {
  it('שומר תיעוד של זיכויים שבוטלו ולא מוחק אותם', async () => {
    const id = await submit(dana);
    await vote(yoav, id);
    await unvote(yoav, id);
    await vote(yoav, id);

    const rows = await ctx.database.db.select().from(pointsLedger).where(eq(pointsLedger.action, 'request_vote'));
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.reversedAt !== null)).toHaveLength(1);
    expect(rows.find((row) => row.reversedAt !== null)!.reverseReason).toBe('vote_removed');

    const active = await ctx.database.db
      .select()
      .from(pointsLedger)
      .where(and(eq(pointsLedger.action, 'request_vote'), isNull(pointsLedger.reversedAt)));
    expect(active).toHaveLength(1);
  });
});
