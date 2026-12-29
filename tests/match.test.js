import test from 'node:test';
import assert from 'node:assert/strict';
import { match, runMatch } from '../site/js/match.js';

test('prototype example matches by hand-checked result', () => {
  const held = match(
    { maya: ['cedar', 'lark', 'north', 'bay'], devon: ['lark', 'cedar'], priya: ['cedar', 'lark', 'bay'],
      sam: ['lark', 'north'], lucia: ['bay', 'lark'], jonah: ['lark', 'bay', 'north'] },
    { lark: ['priya', 'maya', 'devon', 'jonah', 'sam', 'lucia'], cedar: ['priya', 'maya', 'devon'],
      bay: ['lucia', 'jonah', 'priya', 'maya'], north: ['sam', 'maya', 'jonah'] },
    { lark: 2, cedar: 1, bay: 1, north: 1 });
  assert.deepEqual(held, { lark: ['maya', 'devon'], cedar: ['priya'], bay: ['lucia'], north: ['sam'] });
});

const shuffled = (a, r) => a.map(x => [r(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const rng = s => () => (s = (s * 48271) % 2147483647) / 2147483647;

test('random markets are stable, within capacity and mutual', () => {
  const r = rng(42);
  for (let n = 0; n < 500; n++) {
    const P = Array.from({ length: 8 }, (_, i) => 'p' + i), J = ['a', 'b', 'c', 'd'];
    const A = Object.fromEntries(P.map(p => [p, shuffled(J, r).slice(0, 1 + Math.floor(r() * 4))]));
    const R = Object.fromEntries(J.map(j => [j, shuffled(P, r).slice(0, Math.floor(r() * 9))]));
    const cap = Object.fromEntries(J.map(j => [j, 1 + Math.floor(r() * 3)]));
    const held = match(A, R, cap), of = p => J.find(j => held[j].includes(p));
    assert.equal(new Set(Object.values(held).flat()).size, Object.values(held).flat().length);
    for (const j of J) assert.ok(held[j].length <= cap[j]);
    for (const p of P) {
      const got = of(p), better = got ? A[p].slice(0, A[p].indexOf(got)) : A[p];
      if (got) assert.ok(A[p].includes(got) && R[got].includes(p));
      for (const j of better) if (R[j].includes(p)) {
        assert.equal(held[j].length, cap[j], 'blocking pair: open seat');
        assert.ok(held[j].every(x => R[j].indexOf(x) < R[j].indexOf(p)), 'blocking pair: preferred');
      }
    }
  }
});

test('runMatch ignores closed jobs, old cycles, duplicates and people not interviewed', () => {
  const jobs = [{ id: 'j1', cycle: 'c', status: 'open', openings: 1 }, { id: 'j2', cycle: 'c', status: 'closed', openings: 1 }];
  const app = (jobId, premedId, status) => ({ jobId, premedId, status, cycle: 'c' });
  const held = runMatch({ cycle: 'c', jobs,
    apps: [app('j1', 'x', 'applied'), app('j1', 'y', 'interviewed'), app('j2', 'y', 'interviewed'), app('j1', 'z', 'interviewed')],
    premedRanks: [{ id: 'x', cycle: 'c', list: ['j1'] }, { id: 'y', cycle: 'c', list: ['j2', 'j1', 'j1'] }, { id: 'z', cycle: 'old', list: ['j1'] }],
    jobRanks: [{ id: 'j1', cycle: 'c', list: ['x', 'z', 'y', 'y'] }, { id: 'j2', cycle: 'c', list: ['y'] }] });
  assert.deepEqual(held, { j1: ['y'] });
});
