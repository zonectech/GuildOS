import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { MongoClient } = require('mongodb');
const root = path.resolve(import.meta.dirname, '..', '..');
const api = 'http://localhost:3004';
const site = 'http://localhost:3005';
const mongo = 'mongodb://127.0.0.1:27018/ontheroll_test?replicaSet=testset&directConnection=true';
const password = (await readFile(path.join(root, 'backend/.testdb/demo-password.txt'), 'utf8')).trim();
const browser = await chromium.launch({ executablePath: process.env.TEST_BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const dbClient = new MongoClient(mongo);
const marker = `E2E ${Date.now()}`;
let seedRoomId;

async function login(context, email) {
  const res = await context.request.post(`${api}/api/auth/login`, { data: { email, password }, headers: { origin: site } });
  assert.equal(res.status(), 200, `Demo login failed: ${email}`);
}
async function ok(response, label) {
  if (!response.ok()) throw new Error(`${label}: HTTP ${response.status()} ${(await response.text()).slice(0, 400)}`);
  return response.json();
}
async function go(page, url) {
  await page.goto(`${site}${url}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
}

try {
  assert.equal(new URL(api).hostname, 'localhost');
  assert.equal(new URL(site).port, '3005');
  const env = await (await fetch(`${site}/login`)).text();
  assert.ok(env.includes('Kintriva'), 'Test website unavailable');
  await dbClient.connect();
  const db = dbClient.db('ontheroll_test');
  const organizer = await db.collection('users').findOne({ email: 'demo-organizer@example.com' });
  const student = await db.collection('users').findOne({ email: 'demo-student@example.com' });
  const community = await db.collection('communities').findOne({ slug: 'demo-ai-society' });
  assert.ok(organizer && student && community, 'Run npm run demo:test first');
  await db.collection('eventcreationguards').updateOne({ key: `user:${organizer._id}` }, { $set: { nextAllowedAt: new Date(0), windowCount: 0 } });
  await db.collection('eventcreationguards').updateOne({ key: `community:${community._id}` }, { $set: { nextAllowedAt: new Date(0), windowCount: 0 } });
  const org = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const stu = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await login(org, 'demo-organizer@example.com');
  await login(stu, 'demo-student@example.com');
  const op = await org.newPage();
  const sp = await stu.newPage();

  // Create, autosave and publish an event using the same organizer form as the site.
  await go(op, '/events/new');
  await op.getByPlaceholder('Intro to Machine Learning').fill(`${marker} Event`);
  await op.getByPlaceholder('What will students do and learn? Who is it for? What should they bring?').fill('A private test fixture for checking event creation and editing.');
  await op.getByLabel('Venue', { exact: true }).fill('Test hall');
  try { await op.waitForURL(/\/events\/[^/]+\/edit/, { timeout: 25000 }); }
  catch { throw new Error(`Event draft did not autosave. URL: ${new URL(op.url()).pathname}; page: ${(await op.locator('main').innerText()).slice(0, 1800)}`); }
  const eventEditPath = new URL(op.url()).pathname;
  await op.reload({ waitUntil: 'domcontentloaded' });
  await op.getByPlaceholder('Intro to Machine Learning').waitFor({ timeout: 20000 });
  assert.equal(await op.getByPlaceholder('Intro to Machine Learning').inputValue(), `${marker} Event`);
  for (let i = 0; i < 3; i++) await op.getByRole('button', { name: /^Next/ }).click();
  await op.getByRole('button', { name: 'Publish event' }).click();
  await op.getByText('Your event is published').waitFor({ timeout: 20000 });
  console.log('PASS event creation, autosave, reload and publication');

  // Published edits must reject missing required details and persist valid changes.
  await go(op, eventEditPath);
  await op.getByLabel('Venue', { exact: true }).waitFor({ timeout: 20000 });
  await op.getByLabel('Venue', { exact: true }).fill('');
  for (let i = 0; i < 3; i++) await op.getByRole('button', { name: /^Next/ }).click();
  await op.getByRole('button', { name: 'Add the venue' }).waitFor();
  await op.getByRole('button', { name: 'Add the venue' }).click();
  await op.getByLabel('Venue', { exact: true }).fill('Updated test hall');
  for (let i = 0; i < 3; i++) await op.getByRole('button', { name: /^Next/ }).click();
  await op.getByRole('button', { name: 'Save changes' }).click();
  await op.waitForURL(/\/manage$/, { timeout: 20000 });
  const event = await db.collection('events').findOne({ title: `${marker} Event` });
  assert.equal(event?.venue, 'Updated test hall');
  console.log('PASS published event validation and saved edit');

  // Seed enough history to exercise the real UI's cursor, then deliver a new message as another user.
  const rooms = await ok(await org.request.get(`${api}/api/group-chat/communities/${community._id}/rooms`), 'Load rooms');
  const communityRoom = rooms.rooms.find((room) => room.kind === 'COMMUNITY');
  assert.ok(communityRoom);
  const { ObjectId } = require('mongodb');
  seedRoomId = new ObjectId(communityRoom._id);
  await db.collection('groupchatmessages').insertMany(Array.from({ length: 60 }, (_, i) => ({
    roomId: seedRoomId, userId: student._id, role: 'Member', title: '', content: `${marker} history ${String(i).padStart(2, '0')}`,
    reactions: [], deletedAt: null, createdAt: new Date(Date.now() - 3_600_000 + i * 1000), updatedAt: new Date(),
  })));
  await go(op, '/inbox/team/demo-ai-society?tab=groups');
  await op.getByRole('button', { name: /AI Builders Club chat/i }).click();
  await op.getByRole('button', { name: 'Load older messages' }).click();
  await op.getByText(`${marker} history 00`, { exact: true }).waitFor({ timeout: 10000 });
  await ok(await stu.request.post(`${api}/api/group-chat/rooms/${communityRoom._id}/messages`, { data: { content: `${marker} incoming` }, headers: { origin: site } }), 'Send group message');
  await op.getByText(`${marker} incoming`, { exact: true }).waitFor({ state: 'attached', timeout: 25000 });
  assert.equal(await op.getByText(`${marker} history 00`, { exact: true }).count(), 1);
  console.log('PASS group chat keeps loaded history after a live incoming message');

  const composer = op.getByLabel('Group message', { exact: true });
  await composer.fill(`${marker} group browser send`);
  await op.route('**/api/group-chat/rooms/*/messages', async (route) => {
    if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  const sentResponse = op.waitForResponse((response) => response.url().includes('/api/group-chat/rooms/') && response.url().endsWith('/messages') && response.request().method() === 'POST' && response.status() === 201, { timeout: 15000 });
  await composer.press('Enter');
  await composer.press('Enter');
  await sentResponse;
  const sentCount = await db.collection('groupchatmessages').countDocuments({ roomId: seedRoomId, content: `${marker} group browser send` });
  assert.equal(sentCount, 1);
  console.log('PASS repeated Enter sends one group message');

  // Direct-message round trip through the browser and authenticated isolated API.
  const thread = await ok(await stu.request.post(`${api}/api/inbox/chats`, { data: { communityId: String(community._id), message: `${marker} private question` }, headers: { origin: site } }), 'Open private thread');
  await go(sp, `/inbox?chat=${thread.chat._id}`);
  await sp.getByLabel('Message', { exact: true }).fill(`${marker} browser reply`);
  await sp.getByRole('button', { name: 'Send', exact: true }).click();
  await sp.getByText(`${marker} browser reply`, { exact: true }).waitFor({ timeout: 15000 });
  const opened = await ok(await org.request.get(`${api}/api/inbox/chats/${thread.chat._id}`), 'Open team thread');
  assert.ok(opened.messages.some((message) => message.content === `${marker} browser reply`));
  console.log('PASS private message sent through browser and visible to organizers');
  await org.close(); await stu.close();
} finally {
  // Only test-created history and the test-created event are removed; the demo community stays intact.
  const db = dbClient.db('ontheroll_test');
  if (seedRoomId) await db.collection('groupchatmessages').deleteMany({ roomId: seedRoomId, content: { $regex: `^${marker}` } }).catch(() => undefined);
  const markerPattern = { $regex: `^${marker}` };
  const messages = await db.collection('communitythreadmessages').find({ content: markerPattern }).toArray().catch(() => []);
  const threads = [...new Set(messages.map((message) => String(message.threadId)))];
  await db.collection('communitythreadmessages').deleteMany({ content: markerPattern }).catch(() => undefined);
  for (const id of threads) {
    const { ObjectId } = require('mongodb');
    const threadId = new ObjectId(id);
    const latest = await db.collection('communitythreadmessages').find({ threadId }).sort({ createdAt: -1 }).limit(1).next();
    if (latest) await db.collection('communitythreads').updateOne({ _id: threadId, lastMessage: markerPattern }, { $set: { lastMessage: latest.content, lastMessageAt: latest.createdAt, lastFromTeam: latest.fromTeam } });
    else await db.collection('communitythreads').deleteOne({ _id: threadId, lastMessage: markerPattern });
  }
  const event = await db.collection('events').findOne({ title: `${marker} Event` }).catch(() => null);
  if (event) await db.collection('events').deleteOne({ _id: event._id }).catch(() => undefined);
  await dbClient.close().catch(() => undefined);
  await browser.close();
}