// Firebase connection. Access control lives in firestore.rules, not here.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import * as F from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import * as U from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { firebaseConfig } from './config.js';

const local = location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('emu');
const cfg = local ? { apiKey: 'demo', projectId: 'demo-preround' } : firebaseConfig;
export const ready = !!cfg;
export const sender = ready && `noreply@${cfg.projectId}.firebaseapp.com`;
const app = ready && initializeApp(cfg);
export const db = ready && F.getFirestore(app);
export const auth = ready && U.initializeAuth(app, { persistence: [U.indexedDBLocalPersistence, U.browserLocalPersistence] });
if (local) { F.connectFirestoreEmulator(db, '127.0.0.1', 8080); U.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); }
export { F, U };

export const ref = (...p) => F.doc(db, ...p);
export const col = (...p) => F.collection(db, ...p);
export const now = F.serverTimestamp;
const row = d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) });
export const rows = async q => (await F.getDocs(q)).docs.map(row);
export const where = (name, ...w) => F.query(col(name), F.where(...w));
export const watch = (q, ok, bad) => F.onSnapshot(q, s => ok(s.docs ? s.docs.map(row) : s.exists() ? row(s) : null), bad);
