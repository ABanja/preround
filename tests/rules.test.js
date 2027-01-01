import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as yes, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, deleteDoc, addDoc, collection, query, where, getDocs, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
const now = serverTimestamp;
const db = (uid, ok = true) => uid ? env.authenticatedContext(uid, { email: uid + '@x.test', email_verified: ok }).firestore() : env.unauthenticatedContext().firestore();
const profile = { name: 'Maya', year: 'Senior', school: '', cert: '', avail: 'June', about: '' };
const org = (o = {}) => ({ name: 'Larkspur', kind: 'practice', area: 'Eastside', about: '', website: '', status: 'verified', ...o });
const job = (o = {}) => ({ orgId: 'lark', orgName: 'Larkspur', orgArea: 'Eastside', orgKind: 'practice', role: 'Medical assistant', type: 'Clinical', pay: 21, hours: 'Full time', start: 'June', text: 'Room patients and take vitals.', status: 'open', cycle: '', openings: 1, createdAt: now(), ...o });
const app = (o = {}) => ({ jobId: 'j', premedId: 'maya', orgId: 'lark', role: 'Medical assistant', orgName: 'Larkspur', cycle: '', profile, note: '', status: 'applied', viaMatch: false, createdAt: now(), updatedAt: now(), ...o });
const cyc = (o = {}) => ({ id: 'c1', name: 'Spring', deadline: Timestamp.fromMillis(Date.now() + 864e5), results: 'April 16', status: 'open', ...o });
const seed = f => env.withSecurityRulesDisabled(c => f(c.firestore()));
const st = (d, s, extra = {}) => updateDoc(d, { status: s, updatedAt: now(), ...extra });

before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-preround', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async d => {
    await Promise.all([
      setDoc(doc(d, 'admins/root'), {}),
      ...['maya', 'devon'].flatMap(u => [setDoc(doc(d, 'users', u), { role: 'premed' }), setDoc(doc(d, 'premeds', u), { profile })]),
      ...['lark', 'bay'].map(u => setDoc(doc(d, 'users', u), { role: 'org' })),
      setDoc(doc(d, 'orgs/lark'), org()), setDoc(doc(d, 'orgs/bay'), org({ name: 'Bayberry', status: 'pending' })),
      setDoc(doc(d, 'orgPrivate/lark'), { contact: 'Dr L', phone: '5551234567', npi: '', email: 'lark@x.test' }),
      setDoc(doc(d, 'jobs/j'), job()), setDoc(doc(d, 'jobs/shut'), job({ status: 'closed' })), setDoc(doc(d, 'jobs/jm'), job({ cycle: 'c1' })),
      setDoc(doc(d, 'config/cycle'), cyc())]);
  });
});

test('accounts: fixed role, adults only, nobody can become admin', async () => {
  const u = (role, adult = true) => ({ role, adult, createdAt: now() });
  await yes(setDoc(doc(db('new'), 'users/new'), u('premed')));
  await no(updateDoc(doc(db('new'), 'users/new'), { role: 'org' }));
  await no(setDoc(doc(db('n2'), 'users/n2'), u('admin')));
  await no(setDoc(doc(db('n2'), 'users/n2'), u('premed', false)));
  await no(setDoc(doc(db('n2'), 'users/n3'), u('premed')));
  await no(setDoc(doc(db('maya'), 'admins/maya'), {}));
});

test('profiles and contact details are private', async () => {
  await yes(getDoc(doc(db('maya'), 'premeds/maya')));
  for (const u of ['devon', 'lark', null]) await no(getDoc(doc(db(u), 'premeds/maya')));
  for (const u of ['maya', 'bay', null]) await no(getDoc(doc(db(u), 'orgPrivate/lark')));
  await yes(getDoc(doc(db('root'), 'orgPrivate/lark')));
  await no(getDocs(collection(db('lark'), 'premeds')));
});

test('orgs cannot verify themselves, and a rename needs a new review', async () => {
  await no(updateDoc(doc(db('bay'), 'orgs/bay'), { status: 'verified' }));
  await no(updateDoc(doc(db('lark'), 'orgs/lark'), { name: 'Mayo Clinic' }));
  await yes(updateDoc(doc(db('lark'), 'orgs/lark'), { about: 'Hi' }));
  await yes(updateDoc(doc(db('lark'), 'orgs/lark'), { name: 'Larkspur West', status: 'pending' }));
  await yes(updateDoc(doc(db('root'), 'orgs/bay'), { status: 'verified' }));
  await no(updateDoc(doc(db('root'), 'orgs/bay'), { name: 'x y' }));
  await no(setDoc(doc(db('maya'), 'orgs/maya'), org({ status: 'pending' })));
  await no(updateDoc(doc(db('bay'), 'orgs/bay'), { website: 'javascript:alert(1)' }));
});

test('listings: only verified orgs, as themselves, with fair pay rules', async () => {
  const L = db('lark'), add = (d, o) => addDoc(collection(d, 'jobs'), job(o));
  await yes(add(L, {}));
  await no(add(db('lark', false), {}));
  await no(add(db('bay'), { orgId: 'bay', orgName: 'Bayberry' }));
  await no(add(db('bay'), {}));
  await no(add(L, { orgName: 'Mayo Clinic' }));
  await no(add(L, { pay: 0 }));
  await no(add(L, { type: 'Shadowing', pay: 5 }));
  await yes(add(L, { type: 'Shadowing', pay: 0 }));
  await no(add(L, { type: 'Volunteer', pay: 0 }));
  await seed(d => updateDoc(doc(d, 'orgs/lark'), { kind: 'volunteer' }));
  await yes(add(L, { type: 'Volunteer', pay: 0, orgKind: 'volunteer' }));
  await no(updateDoc(doc(db('bay'), 'jobs/j'), { status: 'closed' }));
  await yes(updateDoc(doc(db('root'), 'jobs/j'), { status: 'closed' }));
});

test('public sees open listings only', async () => {
  await yes(getDocs(query(collection(db(), 'jobs'), where('status', '==', 'open'))));
  await no(getDocs(collection(db(), 'jobs')));
  await no(getDoc(doc(db(), 'jobs/shut')));
  await yes(getDoc(doc(db('lark'), 'jobs/shut')));
});

test('applying: own name, true profile, open listing, confirmed email', async () => {
  const M = db('maya'), p = doc(M, 'apps/j_maya');
  await no(setDoc(doc(db('maya', false), 'apps/j_maya'), app()));
  await no(setDoc(p, app({ profile: { ...profile, name: 'Dr Maya' } })));
  await no(setDoc(p, app({ status: 'offered' })));
  await no(setDoc(p, app({ orgId: 'bay' })));
  await no(setDoc(doc(M, 'apps/shut_maya'), app({ jobId: 'shut' })));
  await no(setDoc(doc(M, 'apps/j_devon'), app({ premedId: 'devon' })));
  await yes(setDoc(p, app()));
  await no(getDoc(doc(db('devon'), 'apps/j_maya')));
  await no(getDoc(doc(db('bay'), 'apps/j_maya')));
  await yes(getDocs(query(collection(db('lark'), 'apps'), where('orgId', '==', 'lark'))));
});

test('application steps belong to the right side', async () => {
  await seed(d => setDoc(doc(d, 'apps/j_maya'), app()));
  const M = doc(db('maya'), 'apps/j_maya'), L = doc(db('lark'), 'apps/j_maya');
  await no(st(M, 'offered')); await no(st(M, 'accepted')); await no(st(L, 'accepted'));
  await no(st(doc(db('bay'), 'apps/j_maya'), 'interview'));
  await yes(st(L, 'interview')); await yes(st(L, 'interviewed')); await yes(st(L, 'offered'));
  await no(st(L, 'accepted')); await yes(st(M, 'accepted')); await no(st(L, 'declined'));
});

test('match listings cannot be offered by hand before results', async () => {
  await seed(d => setDoc(doc(d, 'apps/jm_maya'), app({ jobId: 'jm', cycle: 'c1', status: 'interviewed' })));
  const L = doc(db('lark'), 'apps/jm_maya');
  await no(st(L, 'offered'));
  await no(st(L, 'offered', { viaMatch: true }));
  await seed(d => updateDoc(doc(d, 'config/cycle'), { status: 'published' }));
  await yes(st(L, 'offered'));
});

test('admin publishes match offers only for interviewed people', async () => {
  await seed(async d => { await setDoc(doc(d, 'apps/jm_maya'), app({ jobId: 'jm', cycle: 'c1', status: 'interviewed' })); await setDoc(doc(d, 'apps/jm_devon'), app({ jobId: 'jm', premedId: 'devon', cycle: 'c1', status: 'withdrawn' })); });
  await yes(st(doc(db('root'), 'apps/jm_maya'), 'offered', { viaMatch: true }));
  await no(st(doc(db('root'), 'apps/jm_devon'), 'offered', { viaMatch: true }));
});

test('messages stay between the two sides', async () => {
  await seed(d => setDoc(doc(d, 'apps/j_maya'), app()));
  const c = u => collection(db(u), 'apps/j_maya/messages'), m = from => ({ from, text: 'Hi', at: now() });
  await yes(addDoc(c('maya'), m('maya'))); await yes(addDoc(c('lark'), m('lark')));
  await no(addDoc(c('lark'), m('maya'))); await no(addDoc(c('devon'), m('devon')));
  await yes(getDocs(c('lark'))); await no(getDocs(c('devon'))); await no(getDocs(c('root')));
  await seed(d => updateDoc(doc(d, 'apps/j_maya'), { status: 'withdrawn' }));
  await no(addDoc(c('lark'), m('lark')));
});

test('hours: only the named org verifies, once', async () => {
  const h = (o = {}) => ({ premedId: 'maya', premedName: 'Maya', orgId: 'lark', orgName: 'Larkspur', date: '2026-12-15', type: 'Shadowing', hours: 4, status: 'waiting', createdAt: now(), ...o });
  const M = collection(db('maya'), 'hours');
  await no(addDoc(M, h({ status: 'verified' }))); await no(addDoc(M, h({ hours: 25 }))); await no(addDoc(M, h({ orgId: 'bay', orgName: 'Bayberry' })));
  await yes(addDoc(M, h({ orgId: '', orgName: 'County hospital', status: 'self' })));
  const r = await yes(addDoc(M, h()));
  await no(updateDoc(doc(db('maya'), r.path), { status: 'verified' })); await no(updateDoc(doc(db('bay'), r.path), { status: 'verified' }));
  await no(updateDoc(doc(db('lark'), r.path), { status: 'verified', hours: 24 }));
  await yes(updateDoc(doc(db('lark'), r.path), { status: 'verified' }));
  await no(updateDoc(doc(db('lark'), r.path), { status: 'rejected' }));
});

test('rank lists are secret and close at the deadline', async () => {
  const M = doc(db('maya'), 'premedRanks/maya'), J = doc(db('lark'), 'jobRanks/jm'), l = { cycle: 'c1', list: ['jm'] }, k = { cycle: 'c1', orgId: 'lark', list: ['maya'] };
  await yes(setDoc(M, l)); await yes(setDoc(J, k));
  await no(getDoc(doc(db('lark'), 'premedRanks/maya'))); await no(getDoc(doc(db('maya'), 'jobRanks/jm')));
  await no(setDoc(doc(db('bay'), 'jobRanks/jm'), { ...k, orgId: 'bay' }));
  await yes(getDocs(collection(db('root'), 'premedRanks')));
  await no(updateDoc(doc(db('lark'), 'config/cycle'), { status: 'published' }));
  await seed(d => setDoc(doc(d, 'config/cycle'), cyc({ deadline: Timestamp.fromMillis(Date.now() - 1000) })));
  await no(setDoc(M, l)); await no(setDoc(J, k));
});

test('a removed org cannot message, offer or verify hours', async () => {
  await seed(async d => {
    await setDoc(doc(d, 'apps/j_maya'), app()); await updateDoc(doc(d, 'orgs/lark'), { status: 'rejected' });
    await setDoc(doc(d, 'hours/h1'), { premedId: 'maya', premedName: 'Maya', orgId: 'lark', orgName: 'Larkspur', date: '2026-12-15', type: 'Shadowing', hours: 4, status: 'waiting', createdAt: now() });
  });
  const L = db('lark'), a = doc(L, 'apps/j_maya'), say = u => addDoc(collection(db(u), 'apps/j_maya/messages'), { from: u, text: 'Hi', at: now() });
  const blocked = async () => { await no(say('lark')); await no(st(a, 'interview')); await no(st(a, 'offered')); await no(updateDoc(doc(L, 'hours/h1'), { status: 'verified' })); };
  await blocked();
  // Sending the profile back for review must not lift the block.
  await yes(updateDoc(doc(L, 'orgs/lark'), { status: 'pending' })); await blocked();
  await yes(say('maya')); await yes(st(a, 'declined'));
});

test('reports reach admins only', async () => {
  const rep = (o = {}) => addDoc(collection(db('maya'), 'reports'), { jobId: 'j', jobRole: 'Medical assistant', orgName: 'Larkspur', uid: 'maya', reason: 'Asks for a fee', at: now(), ...o });
  await no(rep({ jobRole: 'Another listing' })); await no(rep({ orgName: 'Bayberry' })); await no(rep({ jobId: 'missing' }));
  const r = await yes(rep());
  await no(getDoc(doc(db('lark'), r.path))); await yes(getDoc(doc(db('root'), r.path))); await yes(deleteDoc(doc(db('root'), r.path)));
});
