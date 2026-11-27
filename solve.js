// diff-speed: a fast drop-in for makefun-diff 1.0.0 (make.fun's own reference program).
//
// The rule, exactly as the house baseline's vendor/makefun-diff/index.js states it:
// lines are cut after every "\n" (a "\r" is part of its line; a last line with no
// "\n" is a line too); two lines are equal only when they are the same code units,
// newline or its absence included. The edit script keeps the common prefix, then the
// common suffix of what is left; between them Myers's greedy search from the first
// lines, keeping on each diagonal the path reaching furthest into the old text and,
// when a deletion and an insertion reach the same point, the deletion's, never moving
// past either text's end, pruning no edge diagonal, and following every run of equal
// lines as far as it goes; the first path to reach both ends is the script. The patch
// is "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then per hunk
// "@ os ol ns nl" and one line per line it covers ("=" kept, "-" deleted, "+" inserted);
// each change run lists its deletions before its insertions, shows up to 3 kept lines
// before and after it, and two runs at most 6 kept lines apart share a hunk. A line
// that ends its text with no newline is written with one and followed by a line "%".
// Identical texts are the first line alone.
//
// This module reproduces that rule bit for bit, faster: lines are hashed to integers
// once (exact code-unit equality via a Map keyed on the line string), the greedy
// search runs over Int32Array diagonals with no per-step allocation, the furthest
// point of every depth is kept as a snapshot so the winning path is recovered by
// backtracking with the same tie-break, and the patch is rendered from the runs.
//
// Nothing is cached from one case to the next: every run() call builds its own
// line table from its own input.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The runs of the edit script of A[x0 .. x0+N) into B[y0 .. y0+M): [[kind, count], ...]
 * in order, kinds '=' kept, '-' deleted, '+' inserted. The forward search is the
 * header's greedy search (furthest point per diagonal, deletion on ties, no move
 * past either end, no edge pruning, full snakes); the snapshots it keeps let the
 * backtrack below recover the first path to reach both ends, with the same choices.
 */
function myers(A, B, x0, y0, N, M) {
  if (N === 0 && M === 0) return [];
  const Vs = [];
  // Depth 0: the snake from the first lines along diagonal 0.
  let x = 0;
  let y = 0;
  while (x < N && y < M && A[x0 + x] === B[y0 + y]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x;
  Vs.push(v0);
  if (x >= N && y >= M) return [[KEEP, N]];
  let D = -1;
  for (let d = 1; ; d++) {
    const Vd = new Int32Array(2 * d + 1);
    let done = false;
    const prev = Vs[d - 1];
    let idx = 0;
    let downIdx = -2;
    let upIdx = 0;
    for (let k = -d; k <= d; k += 2, idx += 2, downIdx += 2, upIdx += 2) {
      // Furthest x on diagonals k-1 and k+1 at depth d-1 (-1: no path there).
      const vDown = k === -d ? -1 : prev[downIdx];
      const vUp = k === d ? -1 : prev[upIdx];
      // A move past the end of either text is no candidate.
      const canRemove = vDown >= 0 && vDown < N;
      const canAdd = vUp >= 0 && vUp - (k + 1) < M;
      if (!canRemove && !canAdd) { Vd[idx] = -1; continue; }
      // Further into the old text wins; the deletion when both reach one point.
      let nx = (canRemove && (!canAdd || vDown + 1 >= vUp)) ? vDown + 1 : vUp;
      let ny = nx - k;
      while (nx < N && ny < M && A[x0 + nx] === B[y0 + ny]) { nx++; ny++; }
      Vd[idx] = nx;
      if (nx >= N && ny >= M) { D = d; done = true; break; }
    }
    Vs.push(Vd);
    if (done) break;
  }
  // Backtrack the first path to reach both ends, re-applying the same choices.
  const ops = [];
  x = N;
  y = M;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const prev = Vs[d - 1];
    const vDown = k === -d ? -1 : prev[k + d - 2];
    const vUp = k === d ? -1 : prev[k + d];
    const canRemove = vDown >= 0 && vDown < N;
    const canAdd = vUp >= 0 && vUp - (k + 1) < M;
    let prevX;
    let prevY;
    let isDel;
    if (canRemove && (!canAdd || vDown + 1 >= vUp)) {
      isDel = true;
      prevX = vDown;
      prevY = vDown - (k - 1);
    } else {
      isDel = false;
      prevX = vUp;
      prevY = vUp - (k + 1);
    }
    const ex = isDel ? prevX + 1 : prevX;
    const keep = x - ex;
    if (keep > 0) ops.push([KEEP, keep]);
    ops.push([isDel ? DELETE : INSERT, 1]);
    x = prevX;
    y = prevY;
  }
  if (x > 0) ops.push([KEEP, x]);
  // Reverse the backtracked segments, merging neighbours of one kind into runs.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === op[0]) last[1] += op[1];
    else runs.push([op[0], op[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new (the header). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // Lines hashed to integers: exact code-unit equality, compared as ints below.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    A[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const s = b[j];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    B[j] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const mid = myers(A, B, prefix, prefix, n - prefix - suffix, m - prefix - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
