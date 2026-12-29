// Walks the whole service in a real browser against local emulators.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const P = 'demo-preround', FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`, AU = 'http://127.0.0.1:9099';
const own = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const srv = createServer(async (q, r) => {
  const p = normalize(new URL(q.url, 'http://x').pathname).replace(/^[\\/]+/, '') || 'index.html';
  try {
    let b = await readFile(join('site', p));
    // Same policy as production, plus the emulators.
    if (p === 'index.html') b = String(b).replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099");
    r.writeHead(200, { 'Content-Type': type[extname(p)] }).end(b);
  } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const URL0 = `http://127.0.0.1:${srv.address().port}/?emu`;
const browser = await chromium.launch({ channel: 'chrome' });
await mkdir('tests/shots', { recursive: true });
const problems = [], pages = [];
async function person(name, opt = {}) {
  const c = await browser.newContext({ viewport: { width: 1200, height: 900 }, ...opt }), p = await c.newPage(); p.setDefaultTimeout(10000);
  // When a sign-in token changes, Firestore drops its stream and reconnects. That shows up as a 400 on the
  // stream channel plus a blocked connectivity probe. Real failures are caught by the response check below.
  p.on('console', m => m.type() === 'error' && !/^Failed to load resource|google\.com\/images\/cleardot/.test(m.text()) && problems.push(name + ': ' + m.text())); p.on('response', async r => { if (r.status() >= 400 && !(r.status() === 400 && /\/(Listen|Write)\/channel\?.*[?&]SID=/.test(r.url()))) problems.push(`${name}: ${r.status()} ${r.url().slice(0, 160)} ${(await r.text().catch(() => '')).slice(0, 200)}`); }); p.on('pageerror', e => problems.push(name + ': ' + e.message)); p.on('dialog', d => d.accept());
  p.who = name; pages.push(p); await p.goto(URL0); return p;
}
const step = async (n, f) => { await f(); console.log('ok   ' + n); };
const fill = async (p, o) => { for (const [k, v] of Object.entries(o)) await p.fill('#' + k, v); };
const act = (p, t) => p.getByRole('button', { name: t, exact: true }).first().click();
const nav = (p, t) => p.locator('#nav').getByRole('button', { name: t, exact: true }).click();
const see = (p, t) => p.getByText(t).first().waitFor();
const toast = (p, t) => p.locator('#toast', { hasText: t }).waitFor();
async function fits(p, n) { const [a, b] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(a <= b, `${n} overflows: ${a} > ${b}`); await p.screenshot({ path: `tests/shots/${n}.png`, fullPage: true }); }
const lookup = async email => (await (await fetch(`${AU}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:lookup`, { method: 'POST', headers: own, body: JSON.stringify({ email: [email] }) })).json()).users?.[0];
async function signUp(p, role) {
  const email = p.who + '@example.test';
  await act(p, 'Create account'); await fill(p, { email, pw: 'correct-horse-9' }); await p.selectOption('#role', role); await p.check('#adult');
  await p.locator('form[data-f=auth] button.p').click(); await see(p, 'Confirm your email.'); await see(p, 'noreply@demo-preround.firebaseapp.com');
  if (role === 'premed') await fits(p, 'confirm-' + p.who);
  p.uid = (await lookup(email)).localId;
}
async function confirmEmail(p) {
  let mail;
  for (let i = 0; !mail && i < 50; i++) {
    const { oobCodes } = await (await fetch(`${AU}/emulator/v1/projects/${P}/oobCodes`)).json();
    mail = oobCodes.filter(c => c.email === p.who + '@example.test' && c.requestType === 'VERIFY_EMAIL').at(-1);
    if (!mail) await new Promise(r => setTimeout(r, 100));
  }
  await fetch(mail.oobLink);
  await act(p, 'I’ve confirmed it'); await toast(p, 'Email confirmed');
}

try {
  const [org, maya, sam, root] = await Promise.all([person('clinic'), person('maya', { viewport: { width: 390, height: 844 } }), person('sam'), person('root')]);
  await step('accounts for four people', async () => { for (const [p, r] of [[org, 'org'], [maya, 'premed'], [sam, 'premed'], [root, 'premed']]) await signUp(p, r); await Promise.all([org, maya, sam, root].map(confirmEmail)); });
  await step('organization signs up and waits for review', async () => {
    await fill(org, { 'o-name': 'Larkspur <b>Clinic</b>', 'o-area': 'Eastside', 'o-contact': 'Dr. Lindqvist', 'o-phone': '555 123 4567' });
    await act(org, 'Save'); await nav(org, 'Listings'); await see(org, 'You can post once your organization is verified.');
  });
  await step('admin verifies it', async () => {
    await fetch(`${FS}/admins?documentId=${root.uid}`, { method: 'POST', headers: own, body: '{}' }); await root.reload();
    await nav(root, 'Admin'); await see(root, 'Dr. Lindqvist'); await act(root, 'Verify'); await toast(root, 'Verified');
  });
  await step('admin opens a match', async () => {
    const t = new Date(Date.now() + 36e5), loc = new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    await fill(root, { 'c-name': 'Spring match 2027', 'c-due': loc, 'c-res': 'April 16, 2027' }); await act(root, 'Open match'); await see(root, 'Preview unlocks');
  });
  await step('organization posts a rolling, a match and a shadowing listing', async () => {
    const post = async (role, o = {}) => {
      if (o.type) await org.selectOption('#j-type', o.type); else await org.fill('#j-pay', '21');
      await fill(org, { 'j-role': role, 'j-hours': 'Full time', 'j-start': 'June 2027', 'j-text': 'Room patients, take vitals and prepare charts.' });
      if (o.match) await org.check('#j-match'); await act(org, 'Post listing'); await org.locator('.item h3', { hasText: role }).waitFor();
    };
    await post('Front desk'); await post('Medical assistant', { match: true }); await post('Clinic shadowing', { type: 'Shadowing' });
    assert.equal(await org.locator('#j-type option[value=Volunteer]').count(), 0);
  });
  await step('visitors can browse signed out', async () => {
    const v = await person('visitor', { viewport: { width: 390, height: 844 } }); await see(v, 'Clinic shadowing'); assert.equal(await v.locator('.job').count(), 3);
    assert.equal(await v.locator('.job b').count(), 0, 'markup in names must be escaped'); await fits(v, 'browse-mobile');
    await v.fill('#q', 'front'); assert.equal(await v.locator('.job').count(), 1); await v.locator('.job').click(); await see(v, 'Sign in to apply');
  });
  await step('premeds set up profiles and apply', async () => {
    for (const [p, n] of [[maya, 'Maya Test'], [sam, 'Sam Test']]) {
      await nav(p, 'Profile'); await fill(p, { 'p-name': n, 'p-year': 'Senior, biology', 'p-avail': 'June' }); await act(p, 'Save profile'); await p.locator('.job').first().waitFor();
      await p.locator('.job', { hasText: 'Medical assistant' }).click(); await p.fill('#note', 'Hello from ' + n); await act(p, 'Apply with my profile'); await toast(p, 'Applied');
    }
    await maya.locator('.job', { hasText: 'Front desk' }).click(); await act(maya, 'Apply with my profile'); await maya.locator('#dlg').waitFor({ state: 'hidden' });
  });
  await step('rolling hire: offer, then accept', async () => {
    await nav(org, 'Applicants'); const c = org.locator('.item', { hasText: 'For Front desk' }); await c.getByRole('button', { name: 'Offer position' }).click();
    await nav(maya, 'Applied'); await act(maya, 'Accept offer'); await c.getByText('Accepted', { exact: true }).waitFor(); await fits(maya, 'applied-mobile');
  });
  await step('messages arrive live and drafts survive updates', async () => {
    const a = maya.locator('.item', { hasText: 'Medical assistant' }), b = org.locator('.item', { hasText: 'Hello from Maya Test' });
    await a.locator('summary').click(); await b.locator('summary').click(); await b.locator('.send input').fill('half-typed draft');
    await a.locator('.send input').fill('Is parking free?'); await a.getByRole('button', { name: 'Send' }).click(); await b.getByText('Is parking free?').waitFor();
    assert.equal(await b.locator('.send input').inputValue(), 'half-typed draft'); await b.getByRole('button', { name: 'Send' }).click(); await a.getByText('half-typed draft').waitFor();
  });
  await step('interviews and private rank lists', async () => {
    for (const n of ['Maya', 'Sam']) { const c = org.locator('.item', { hasText: `Hello from ${n} Test` }); assert.equal(await c.getByRole('button', { name: 'Offer position' }).count(), 0); await c.getByRole('button', { name: 'Offer interview' }).click(); await c.getByRole('button', { name: 'Mark as interviewed' }).click(); await c.locator('.tag', { hasText: 'Interviewed' }).waitFor(); }
    for (const p of [maya, sam]) { await nav(p, 'Match'); await p.getByRole('button', { name: /^Add Medical/ }).click(); await toast(p, 'List saved'); }
    await nav(org, 'Match'); await act(org, 'Add Sam Test'); await org.locator('.rank', { hasText: 'Sam' }).waitFor(); await act(org, 'Add Maya Test'); await org.locator('.rank', { hasText: 'Maya' }).waitFor();
    await org.getByRole('button', { name: 'Move Maya Test up' }).click(); await org.locator('.rank:first-child', { hasText: 'Maya' }).waitFor(); await fits(org, 'match-org'); await fits(maya, 'match-mobile');
  });
  await step('admin publishes; one opening goes to the first choice', async () => {
    await fetch(`${FS}/config/cycle?updateMask.fieldPaths=deadline`, { method: 'PATCH', headers: own, body: JSON.stringify({ fields: { deadline: { timestampValue: new Date(Date.now() - 1000).toISOString() } } }) });
    await root.locator('button[data-a=preview]:not([disabled])').click(); await see(root, 'Publish 1 offers'); await fits(root, 'admin'); await act(root, 'Publish 1 offers');
    await see(maya, /You matched with/); await see(sam, 'You didn’t match this round');
  });
  await step('hours logged, verified and exported', async () => {
    await nav(maya, 'Hours'); await maya.selectOption('#h-org', org.uid); await fill(maya, { 'h-date': '2026-12-01', 'h-n': '4' }); await act(maya, 'Add and request verification'); await see(maya, 'Waiting for them');
    await nav(org, 'Hours'); await act(org, 'Verify hours'); await maya.locator('.item .tag', { hasText: 'Verified' }).waitFor(); await fits(maya, 'hours-mobile');
    const [d] = await Promise.all([maya.waitForEvent('download'), act(maya, 'Download as spreadsheet (CSV)')]); assert.match(await readFile(await d.path(), 'utf8'), /"2026-12-01".*"4","verified"/);
  });
  await step('report reaches the admin, who closes the listing', async () => {
    await nav(sam, 'Browse'); await sam.locator('.job', { hasText: 'Clinic shadowing' }).click(); await sam.locator('#dlg summary').click(); await sam.fill('#why', 'They asked for a fee'); await act(sam, 'Send report');
    await see(root, 'They asked for a fee'); await act(root, 'Close listing'); await sam.locator('.job', { hasText: 'Clinic shadowing' }).waitFor({ state: 'detached' });
  });
  await step('sign out, sign in, delete account', async () => {
    await act(maya, 'Sign out'); await act(maya, 'Sign in'); await fill(maya, { email: 'maya@example.test', pw: 'correct-horse-9' }); await maya.locator('form[data-f=auth] button.p').click();
    await nav(maya, 'Profile'); await maya.getByText('Delete my account', { exact: true }).click(); await maya.fill('#delpw', 'correct-horse-9'); await act(maya, 'Delete my account for good'); await toast(maya, 'Account deleted');
    assert.equal(await lookup('maya@example.test'), undefined); for (const d of ['premeds/' + maya.uid, 'users/' + maya.uid]) assert.equal((await fetch(`${FS}/${d}`, { headers: own })).status, 404);
  });
  assert.deepEqual(problems, []); console.log('All steps passed, no console errors.');
} catch (e) {
  console.error('FAILED', e.message, '\n', problems.join('\n')); await Promise.all(pages.map(p => p.screenshot({ path: `tests/shots/fail-${p.who}.png` }).catch(() => {}))); process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
