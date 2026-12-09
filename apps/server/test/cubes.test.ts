import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AdminCubeDto,
  AuditPageDto,
  BugRegistryDto,
  CubeDetailDto,
  CubeDto,
  InquiryDetailDto,
  InquirySummaryDto,
  MyCubeDto,
  NotificationListDto,
  UpdateDto,
  UpdateListDto,
} from '@kotel/shared';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

/** בעלי קוביות: dana ו-yoav הם משתמשים רגילים, noa מנהלת. */

let ctx: TestApp;
let dana: TestClient;
let yoav: TestClient;
let noa: TestClient;
let danaId: string;
let yoavId: string;
let sorting: number;
let table: number;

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

const post = (client: TestClient, url: string, payload: object = {}) => client.request({ method: 'POST', url, payload });
const put = (client: TestClient, url: string, payload: object = {}) => client.request({ method: 'PUT', url, payload });
const patch = (client: TestClient, url: string, payload: object) => client.request({ method: 'PATCH', url, payload });
const del = (client: TestClient, url: string) => client.request({ method: 'DELETE', url });
const kinds = async (client: TestClient): Promise<string[]> =>
  (await client.get('/api/notifications')).json<NotificationListDto>().items.map((item) => item.payload.kind);
const actions = async (): Promise<string[]> => (await noa.get('/api/admin/audit?limit=100')).json<AuditPageDto>().items.map((item) => item.action);

async function createCube(name: string): Promise<number> {
  const response = await post(noa, '/api/admin/cubes', { name });
  expect(response.statusCode).toBe(201);
  return response.json<CubeDto>().id;
}

async function assign(cubeId: number, userId: string): Promise<void> {
  expect((await put(noa, `/api/admin/cubes/${cubeId}/owners/${userId}`)).statusCode).toBe(204);
}

async function openBug(client: TestClient, cubeId: number | null, extra: object = {}): Promise<number> {
  const response = await post(client, '/api/inquiries', {
    type: 'bug',
    title: 'המיון מחזיר סדר שגוי',
    body: 'הרצתי את הקובייה על טבלה והסדר יצא הפוך.',
    cubeId,
    ...extra,
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: number }>().id;
}

const bug = async (client: TestClient, id: number): Promise<InquiryDetailDto> => (await client.get(`/api/inquiries/${id}`)).json<InquiryDetailDto>();

const draft = (cubeId: number, extra: object = {}) => ({
  cubeId,
  type: 'capability',
  title: 'מיון לפי כמה עמודות',
  body: 'אפשר עכשיו למיין לפי כמה עמודות.',
  ...extra,
});

async function publish(client: TestClient, cubeId: number, extra: object = {}): Promise<UpdateDto> {
  const response = await post(client, '/api/cube-updates', draft(cubeId, extra));
  expect(response.statusCode).toBe(201);
  return response.json<UpdateDto>();
}

beforeEach(async () => {
  ctx = await createTestApp();
  dana = await join('dana');
  yoav = await join('yoav');
  noa = await join('noa');
  danaId = (await dana.me()).id;
  yoavId = (await yoav.me()).id;
  sorting = await createCube('קוביית מיון');
  table = await createCube('קוביית טבלה');
});
afterEach(async () => {
  await ctx.close();
});

describe('קטלוג ושיוך בעלי קוביות', () => {
  it('כמה בעלים לקובייה, כמה קוביות למשתמש', async () => {
    await assign(sorting, danaId);
    await assign(sorting, yoavId);
    await assign(table, danaId);

    const cubes = (await noa.get('/api/admin/cubes')).json<AdminCubeDto[]>();
    expect(cubes.find((cube) => cube.id === sorting)!.owners).toHaveLength(2);
    const mine = (await dana.get('/api/cubes/mine')).json<MyCubeDto[]>();
    expect(mine.map((cube) => cube.id).sort()).toEqual([sorting, table].sort());
    expect((await dana.me()).ownsCubes).toBe(true);
    expect((await noa.me()).ownsCubes).toBe(false);

    // שיוך חוזר לא נכשל ולא נרשם פעמיים.
    await assign(sorting, danaId);
    expect((await actions()).filter((action) => action === 'cube.owner_added')).toHaveLength(3);
  });

  it('רק מנהל מנהל את הקטלוג, והשם האמיתי של הבעלים לא נחשף', async () => {
    await assign(sorting, yoavId);
    expect((await dana.get('/api/admin/cubes')).statusCode).toBe(403);
    expect((await post(dana, '/api/admin/cubes', { name: 'שלי' })).statusCode).toBe(403);
    expect((await put(dana, `/api/admin/cubes/${sorting}/owners/${danaId}`)).statusCode).toBe(403);

    const response = await dana.get(`/api/cubes/${sorting}`);
    expect(response.json<CubeDetailDto>().owners.map((owner) => owner.nickname)).toEqual(['בנאי']);
    expect(response.body).not.toContain('יואב כהן');
  });

  it('שם קובייה ייחודי, ושינוי שם מתעדכן בפניות', async () => {
    expect((await post(noa, '/api/admin/cubes', { name: 'קוביית מיון' })).statusCode).toBe(409);
    const id = await openBug(dana, sorting);
    await patch(noa, `/api/admin/cubes/${sorting}`, { name: 'מיון מתקדם' });
    expect((await bug(dana, id)).cubeName).toBe('מיון מתקדם');
  });

  it('קובייה לא פעילה לא מוצעת ולא נבחרת', async () => {
    await patch(noa, `/api/admin/cubes/${sorting}`, { isActive: false });
    expect((await dana.get('/api/cubes')).json<CubeDto[]>().map((cube) => cube.id)).toEqual([table]);
    const response = await post(dana, '/api/inquiries', { type: 'bug', title: 'תקלה כלשהי', body: 'פירוט מלא של התקלה.', cubeId: sorting });
    expect(response.statusCode).toBe(409);
  });
});

describe('עדכוני בעלי קוביות', () => {
  beforeEach(async () => {
    await assign(sorting, danaId);
  });

  it('בעל קובייה מפרסם רק בקובייה שלו', async () => {
    const update = await publish(dana, sorting, { isImportant: true, linkUrl: 'https://flow.internal/docs' });
    expect(update).toMatchObject({ cubeId: sorting, cubeName: 'קוביית מיון', isImportant: true, canEdit: true });
    expect((await post(dana, '/api/cube-updates', draft(table))).statusCode).toBe(403);
    expect((await post(yoav, '/api/cube-updates', draft(sorting))).statusCode).toBe(403);
    // עדכון לא יכול לעבור לקובייה של מישהו אחר.
    expect((await put(dana, `/api/cube-updates/${update.id}`, draft(table))).statusCode).toBe(403);

    const all = (await yoav.get('/api/updates')).json<UpdateListDto>().items;
    expect(all[0]).toMatchObject({ id: update.id, isNew: true, canEdit: false });
    expect(all[0]!.author!.nickname).toBe('סותתת');
    expect((await yoav.get(`/api/updates?cubeId=${sorting}`)).json<UpdateListDto>().total).toBe(1);
    expect((await yoav.get(`/api/updates?cubeId=${table}`)).json<UpdateListDto>().total).toBe(0);

    await post(yoav, '/api/updates/seen');
    expect((await yoav.get('/api/updates')).json<UpdateListDto>().items[0]!.isNew).toBe(false);
  });

  it('עריכה והסרה: רק הכותב או מנהל', async () => {
    await assign(sorting, yoavId);
    const update = await publish(dana, sorting);
    expect((await put(yoav, `/api/cube-updates/${update.id}`, draft(sorting))).statusCode).toBe(403);
    expect((await del(yoav, `/api/cube-updates/${update.id}`)).statusCode).toBe(403);
    expect((await put(dana, `/api/cube-updates/${update.id}`, draft(sorting, { title: 'כותרת חדשה' }))).statusCode).toBe(200);
    expect((await put(noa, `/api/cube-updates/${update.id}`, draft(sorting, { title: 'תיקון של מנהלת' }))).statusCode).toBe(200);
    expect((await del(dana, `/api/cube-updates/${update.id}`)).statusCode).toBe(204);
    expect(await actions()).toEqual(expect.arrayContaining(['update.published', 'update.edited', 'update.deleted']));
  });

  it('טיוטה גלויה רק לכותב, ועדכון של צוות Flow לא נערך דרך נתיב הקוביות', async () => {
    const update = await publish(dana, sorting, { isPublished: false });
    expect((await yoav.get('/api/updates')).json<UpdateListDto>().total).toBe(0);
    expect((await yoav.get(`/api/updates?cubeId=${sorting}&includeDrafts=1`)).json<UpdateListDto>().total).toBe(0);
    expect((await dana.get('/api/updates?mine=1')).json<UpdateListDto>().items.map((item) => item.id)).toEqual([update.id]);

    const flow = await post(noa, '/api/admin/updates', { type: 'general', title: 'הודעה של הצוות', body: 'תוכן ההודעה.' });
    expect((await del(dana, `/api/cube-updates/${flow.json<UpdateDto>().id}`)).statusCode).toBe(404);
  });

  it('קישור ותמונה: רק http ורק תמונה אמיתית', async () => {
    expect((await post(dana, '/api/cube-updates', draft(sorting, { linkUrl: 'javascript:alert(1)' }))).statusCode).toBe(400);
    const fake = Buffer.from('<script>alert(1)</script>').toString('base64');
    expect((await post(dana, '/api/cube-updates', draft(sorting, { image: { mime: 'image/png', data: fake } }))).statusCode).toBe(400);

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const image = { mime: 'image/png', data: png.toString('base64') };
    const update = await publish(dana, sorting, { image });
    const served = await yoav.get(update.imageUrl!);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.rawPayload.equals(png)).toBe(true);

    // עריכה בלי שדה התמונה משאירה אותה, ו-null מסיר.
    expect((await put(dana, `/api/cube-updates/${update.id}`, draft(sorting))).json<UpdateDto>().imageUrl).not.toBeNull();
    expect((await put(dana, `/api/cube-updates/${update.id}`, draft(sorting, { image: null }))).json<UpdateDto>().imageUrl).toBeNull();

    const hidden = await publish(dana, sorting, { image, isPublished: false });
    expect((await yoav.get(hidden.imageUrl!)).statusCode).toBe(404);
  });

  it('הסרת השיוך מבטלת הרשאות ולא מוחקת היסטוריה', async () => {
    const update = await publish(dana, sorting);
    const id = await openBug(dana, sorting);
    const others = await openBug(yoav, sorting);
    expect((await dana.get(`/api/inquiries/${others}`)).statusCode).toBe(200);

    expect((await del(noa, `/api/admin/cubes/${sorting}/owners/${danaId}`)).statusCode).toBe(204);
    expect((await dana.me()).ownsCubes).toBe(false);
    expect((await post(dana, '/api/cube-updates', draft(sorting))).statusCode).toBe(403);
    expect((await put(dana, `/api/cube-updates/${update.id}`, draft(sorting))).statusCode).toBe(403);
    expect((await dana.get(`/api/inquiries/${others}`)).statusCode).toBe(404);
    expect((await dana.get(`/api/comments/inquiry/${others}`)).statusCode).toBe(404);
    expect((await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'public' })).statusCode).toBe(403);

    expect((await yoav.get('/api/updates')).json<UpdateListDto>().items.map((item) => item.id)).toEqual([update.id]);
    expect((await bug(dana, id)).isMine).toBe(true);
    expect(await actions()).toContain('cube.owner_removed');
  });
});

describe('תקלות בקוביות', () => {
  beforeEach(async () => {
    await assign(sorting, danaId);
  });

  it('בעל הקובייה רואה תקלה פרטית בלי זהות המדווח, וחושף אותה', async () => {
    const id = await openBug(yoav, sorting);
    expect(await kinds(dana)).toContain('cube_bug_opened');
    const seen = await dana.get(`/api/inquiries/${id}`);
    expect(seen.json<InquiryDetailDto>()).toMatchObject({ visibility: 'private', canManageBug: true, canVerifyResolution: false, author: null });
    expect(seen.body).not.toContain('בנאי');
    expect((await dana.get('/api/cubes/mine')).json<MyCubeDto[]>()[0]!.openBugCount).toBe(1);

    expect((await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'public' })).statusCode).toBe(204);
    const list = (await yoav.get(`/api/bugs?cubeId=${sorting}`)).json<BugRegistryDto>();
    expect(list.items[0]).toMatchObject({ id, visibility: 'public', canManage: false, authorName: null });
    expect((await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'private' })).statusCode).toBe(204);
    expect((await actions()).filter((action) => action === 'inquiry.updated')).toHaveLength(2);
  });

  it('תקלה בקובייה אחרת, או בשם זהה בטקסט חופשי, לא נגישה לבעל הקובייה', async () => {
    const other = await openBug(yoav, table);
    const freeText = await openBug(yoav, null, { cubeName: 'קוביית מיון' });
    for (const id of [other, freeText]) {
      expect((await dana.get(`/api/inquiries/${id}`)).statusCode).toBe(404);
      expect((await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'public' })).statusCode).toBe(404);
    }
    // מנהל משייך את התקלה לקובייה לפי מזהה, ואז היא נגישה.
    await patch(noa, `/api/admin/inquiries/${freeText}`, { cubeId: sorting });
    expect((await dana.get(`/api/inquiries/${freeText}`)).statusCode).toBe(200);
  });

  it('חשיפה בעת הפתיחה: רק בעל הקובייה או מנהל', async () => {
    const id = await openBug(dana, sorting, { visibility: 'public' });
    expect((await yoav.get(`/api/inquiries/${id}`)).statusCode).toBe(200);
    const payload = { type: 'bug', title: 'תקלה כלשהי', body: 'פירוט מלא של התקלה.', visibility: 'public' };
    expect((await post(yoav, '/api/inquiries', { ...payload, cubeId: sorting })).statusCode).toBe(403);
    expect((await post(dana, '/api/inquiries', { ...payload, cubeId: table })).statusCode).toBe(403);
    expect((await post(dana, '/api/inquiries', { ...payload, type: 'question', visibility: 'private' })).statusCode).toBe(403);
  });

  it('פותח התקלה מאמת את הפתרון', async () => {
    const id = await openBug(yoav, sorting);
    expect((await post(yoav, `/api/inquiries/${id}/verify-resolution`)).statusCode).toBe(409);
    // "נפתרה" ו"נסגרה" לא פתוחות לבעל הקובייה, כדי שלא יעקוף את האימות.
    expect((await patch(dana, `/api/inquiries/${id}/bug`, { bugStatus: 'resolved' })).statusCode).toBe(400);
    expect((await patch(dana, `/api/inquiries/${id}/bug`, { bugStatus: 'awaiting_verification' })).statusCode).toBe(204);
    expect(await kinds(yoav)).toContain('bug_status_changed');

    const before = (await yoav.me()).points;
    expect((await post(yoav, `/api/inquiries/${id}/verify-resolution`)).statusCode).toBe(204);
    const verified = await bug(yoav, id);
    expect(verified).toMatchObject({ bugStatus: 'resolved', resolutionVerifiedBy: 'opener', canVerifyResolution: false });
    expect(verified.resolutionVerifiedAt).not.toBeNull();
    // אימות הפתרון לא מזכה את המדווח בנקודות. אלה ניתנות רק על אישור התקלה בידי מנהל.
    expect((await yoav.me()).points).toBe(before);
    expect(verified.bugVerified).toBe(false);
    expect(await actions()).toContain('inquiry.resolution_verified');

    // פתיחה מחדש מבטלת את האימות.
    await patch(noa, `/api/admin/inquiries/${id}`, { bugStatus: 'in_progress' });
    expect((await bug(yoav, id)).resolutionVerifiedAt).toBeNull();
  });

  it('בעל הקובייה מאמת תקלה בקובייה שלו, גם אם לא הוא פתח אותה', async () => {
    const id = await openBug(yoav, sorting);
    await patch(dana, `/api/inquiries/${id}/bug`, { bugStatus: 'awaiting_verification' });
    expect((await bug(dana, id)).canVerifyResolution).toBe(true);
    const awaiting = (await dana.get('/api/bugs?filter=all&status=awaiting_verification')).json<BugRegistryDto>();
    expect(awaiting.items.map((item) => item.id)).toEqual([id]);
    expect((await post(dana, `/api/inquiries/${id}/verify-resolution`)).statusCode).toBe(204);
    expect(await bug(yoav, id)).toMatchObject({ bugStatus: 'resolved', resolutionVerifiedBy: 'cube_owner', canVerifyResolution: false });
  });

  it('בעל קובייה לא מאמת תקלה בקובייה אחרת או אחרי שהשיוך הוסר. מנהל רשאי תמיד', async () => {
    const other = await openBug(yoav, table);
    await patch(noa, `/api/admin/inquiries/${other}`, { bugStatus: 'awaiting_verification', visibility: 'public' });
    expect((await bug(dana, other)).canVerifyResolution).toBe(false);
    expect((await post(dana, `/api/inquiries/${other}/verify-resolution`)).statusCode).toBe(403);

    const id = await openBug(yoav, sorting);
    await patch(dana, `/api/inquiries/${id}/bug`, { bugStatus: 'awaiting_verification', visibility: 'public' });
    await del(noa, `/api/admin/cubes/${sorting}/owners/${danaId}`);
    expect((await post(dana, `/api/inquiries/${id}/verify-resolution`)).statusCode).toBe(403);
    expect((await post(noa, `/api/inquiries/${id}/verify-resolution`)).statusCode).toBe(204);
    expect((await bug(yoav, id)).resolutionVerifiedBy).toBe('admin');
  });

  it('תגובה לתקלה ציבורית מתריעה לבעלי הקובייה, ותיוג רק לבעלים', async () => {
    const id = await openBug(yoav, sorting);
    await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'public' });
    await post(yoav, `/api/comments/inquiry/${id}`, { body: 'קורה גם בטבלאות קטנות' });
    expect(await kinds(dana)).toContain('cube_bug_comment');

    expect((await post(noa, `/api/admin/inquiries/${id}/tag`, { userId: yoavId })).statusCode).toBe(409);
    expect((await post(dana, `/api/admin/inquiries/${id}/tag`, { userId: danaId })).statusCode).toBe(403);
    expect((await post(noa, `/api/admin/inquiries/${id}/tag`, { userId: danaId })).statusCode).toBe(204);
    expect(await kinds(dana)).toContain('bug_tagged');
  });

  it('בעל קובייה שהוסר לא מקבל התראות מדיון פרטי', async () => {
    const id = await openBug(yoav, sorting);
    await post(dana, `/api/comments/inquiry/${id}`, { body: 'בודקת את זה' });
    await del(noa, `/api/admin/cubes/${sorting}/owners/${danaId}`);
    const before = (await kinds(dana)).length;
    await post(yoav, `/api/comments/inquiry/${id}`, { body: 'תודה, מחכה לעדכון' });
    expect(await kinds(dana)).toHaveLength(before);
  });

  it('שאלה פרטית לא נחשפת לבעל הקובייה, ופעולות תקלה לא חלות על שאלה', async () => {
    const response = await post(yoav, '/api/inquiries', { type: 'question', title: 'איך ממיינים?', body: 'לא הצלחתי למיין את הטבלה.', cubeId: sorting });
    const { id } = response.json<{ id: number }>();
    expect((await patch(dana, `/api/inquiries/${id}/bug`, { visibility: 'private' })).statusCode).toBe(409);
    await patch(noa, `/api/admin/inquiries/${id}`, { visibility: 'private' });
    expect((await dana.get(`/api/inquiries/${id}`)).statusCode).toBe(404);
    const mine = (await yoav.get('/api/inquiries?mine=1')).json<InquirySummaryDto[]>();
    expect(mine[0]!.cubeId).toBe(sorting);
  });
});
