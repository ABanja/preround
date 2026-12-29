// Applicant-proposing deferred acceptance, the method residency matching uses.
// A: { premedId: [jobId, ...] }  R: { jobId: [premedId, ...] }  cap: { jobId: openings }
// Only mutual rankings can match. The result doesn't depend on processing order,
// and no premed can do better by misreporting their true order.
export function match(A, R, cap) {
  const at = {}, held = {}, queue = Object.keys(A);
  for (const a of queue) at[a] = 0;
  for (const j of Object.keys(R)) held[j] = [];
  while (queue.length) {
    const a = queue.shift(), j = A[a][at[a]++];
    if (j === undefined) continue;
    if (!R[j]?.includes(a)) { queue.unshift(a); continue; }
    held[j].push(a);
    held[j].sort((x, y) => R[j].indexOf(x) - R[j].indexOf(y));
    if (held[j].length > cap[j]) queue.unshift(held[j].pop());
  }
  return held;
}

// Builds the match from stored records. Only people actually interviewed for a
// listing that is still open can be matched to it, whatever the lists say.
export function runMatch({ cycle, jobs, apps, premedRanks, jobRanks }) {
  const open = new Map(jobs.filter(j => j.cycle === cycle && j.status === 'open').map(j => [j.id, j]));
  const ok = new Set(apps.filter(a => a.cycle === cycle && a.status === 'interviewed' && open.has(a.jobId))
    .map(a => a.jobId + '_' + a.premedId));
  const A = {}, R = {}, cap = {};
  for (const r of premedRanks) if (r.cycle === cycle)
    A[r.id] = [...new Set(r.list)].filter(j => ok.has(j + '_' + r.id));
  for (const [id, j] of open) { R[id] = []; cap[id] = j.openings; }
  for (const r of jobRanks) if (r.cycle === cycle && open.has(r.id))
    R[r.id] = [...new Set(r.list)].filter(p => ok.has(r.id + '_' + p));
  return match(A, R, cap);
}
