// Rubik's Cube solver: Kociemba two-phase algorithm with improvement search.
// Deterministic: search effort is bounded by a node counter, never by wall clock.
// Node.js standard library only.
import * as fs from "node:fs";
import * as path from "node:path";

const NODE_BUDGET = 5000000;
const FACE_LETTERS = ["U", "R", "F", "D", "L", "B"];
const POWER_SUFFIX = ["", "2", "'"];

// Facelet layout: U1..U9 = 0..8, R1..R9 = 9..17, F1..F9 = 18..26,
// D1..D9 = 27..35, L1..L9 = 36..44, B1..B9 = 45..53.
// Corner order: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB.
const CORNER_FACELET = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];
// Edge order: UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
const EDGE_FACELET = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
];
// Colors: U=0, R=1, F=2, D=3, L=4, B=5. First color is the primary (U/D, resp. F/B) color.
const CORNER_COLORS = [
  [0, 1, 2],
  [0, 2, 4],
  [0, 4, 5],
  [0, 5, 1],
  [3, 2, 1],
  [3, 4, 2],
  [3, 5, 4],
  [3, 1, 5],
];
const EDGE_COLORS = [
  [0, 1],
  [0, 2],
  [0, 4],
  [0, 5],
  [3, 1],
  [3, 2],
  [3, 4],
  [3, 5],
  [2, 1],
  [2, 4],
  [5, 4],
  [5, 1],
];

// Quarter-turn cubie moves for faces U, R, F, D, L, B.
// cp[i] / ep[i]: cubie that moves into position i. co[i] / eo[i]: orientation delta.
const BASIC_MOVES = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function identityCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Apply cubie a first, then cubie b.
function multiply(a, b) {
  const r = identityCubie();
  for (let i = 0; i < 8; i++) {
    r.cp[i] = a.cp[b.cp[i]];
    r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    r.ep[i] = a.ep[b.ep[i]];
    r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return r;
}

// 18 moves: index = face * 3 + power (0 = quarter, 1 = half, 2 = three-quarter).
const MOVES18 = [];
for (let face = 0; face < 6; face++) {
  let m = BASIC_MOVES[face];
  MOVES18.push(m);
  m = multiply(m, BASIC_MOVES[face]);
  MOVES18.push(m);
  m = multiply(m, BASIC_MOVES[face]);
  MOVES18.push(m);
}
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const OPPOSITE_FACE = [3, 4, 5, 0, 1, 2];

// Binomial coefficients C[n][k] for n <= 12.
const BINOM = [];
for (let n = 0; n < 13; n++) {
  BINOM.push(new Array(13).fill(0));
  BINOM[n][0] = 1;
  BINOM[n][n] = 1;
  for (let k = 1; k < n; k++) BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
function binom(n, k) {
  if (k < 0 || k > n || n < 0) return 0;
  return BINOM[n][k];
}

// --- Coordinates ---
function getTwist(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + c.co[i];
  return v;
}
function setTwist(c, v) {
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    s += c.co[i];
    v = Math.floor(v / 3);
  }
  c.co[7] = (3 - (s % 3)) % 3;
}
function getFlip(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i];
  return v;
}
function setFlip(c, v) {
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    s += c.eo[i];
    v = Math.floor(v / 2);
  }
  c.eo[11] = s % 2;
}
function getSlice(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
function setSlice(c, v) {
  const pos = [0, 0, 0, 0];
  let p = 11;
  while (binom(p, 4) > v) p--;
  pos[3] = p;
  v -= binom(p, 4);
  p--;
  while (binom(p, 3) > v) p--;
  pos[2] = p;
  v -= binom(p, 3);
  p--;
  while (binom(p, 2) > v) p--;
  pos[1] = p;
  v -= binom(p, 2);
  p--;
  while (binom(p, 1) > v) p--;
  pos[0] = p;
  const isSlice = new Set(pos);
  let ud = 0;
  let sl = 8;
  for (let i = 0; i < 12; i++) {
    if (isSlice.has(i)) c.ep[i] = sl++;
    else c.ep[i] = ud++;
  }
}
const FACT8 = [5040, 720, 120, 24, 6, 2, 1, 1];
function permRank8(a) {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 8; j++) if (a[j] < a[i]) cnt++;
    v = v * (8 - i) + cnt;
  }
  return v;
}
function permUnrank8(v) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const out = new Array(8);
  for (let i = 0; i < 8; i++) {
    const f = FACT8[i];
    const idx = Math.floor(v / f);
    v = v % f;
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}
function getCornerPerm(c) {
  return permRank8(c.cp);
}
function setCornerPerm(c, v) {
  c.cp = permUnrank8(v);
}
function getUDEdgePerm(c) {
  return permRank8(c.ep.slice(0, 8));
}
function setUDEdgePerm(c, v) {
  const p = permUnrank8(v);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
}
function getSliceEdgePerm(c) {
  const a = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  let v = 0;
  for (let i = 0; i < 4; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 4; j++) if (a[j] < a[i]) cnt++;
    v = v * (4 - i) + cnt;
  }
  return v;
}
function setSliceEdgePerm(c, v) {
  const avail = [0, 1, 2, 3];
  const fact = [6, 2, 1, 1];
  for (let i = 0; i < 4; i++) {
    const f = fact[i];
    const idx = Math.floor(v / f);
    v = v % f;
    c.ep[8 + i] = avail.splice(idx, 1)[0] + 8;
  }
}

const GOAL_SLICE = getSlice(identityCubie());

// --- Facelet parsing ---
function parseCube(text) {
  const letters = text.toUpperCase().match(/[A-Z]/g) || [];
  if (letters.length !== 54) {
    throw new Error("cube.txt must contain exactly 54 facelet letters, got " + letters.length);
  }
  const centers = [letters[4], letters[13], letters[22], letters[31], letters[40], letters[49]];
  const colorOf = {};
  centers.forEach((ch, i) => {
    colorOf[ch] = i;
  });
  const facelets = letters.map((ch) => {
    const v = colorOf[ch];
    if (v === undefined) throw new Error("unknown facelet letter: " + ch);
    return v;
  });
  const c = identityCubie();
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((f) => facelets[f]);
    const key = cols.slice().sort((x, y) => x - y).join(",");
    let found = -1;
    let ori = 0;
    for (let j = 0; j < 8; j++) {
      const cc = CORNER_COLORS[j];
      if (cc.slice().sort((x, y) => x - y).join(",") === key) {
        found = j;
        ori = cols.indexOf(cc[0]);
        break;
      }
    }
    if (found < 0) throw new Error("invalid corner cubie at position " + i);
    c.cp[i] = found;
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELET[i].map((f) => facelets[f]);
    let found = -1;
    let ori = 0;
    for (let j = 0; j < 12; j++) {
      const ec = EDGE_COLORS[j];
      if ((cols[0] === ec[0] && cols[1] === ec[1]) || (cols[0] === ec[1] && cols[1] === ec[0])) {
        found = j;
        ori = cols[0] === ec[0] ? 0 : 1;
        break;
      }
    }
    if (found < 0) throw new Error("invalid edge cubie at position " + i);
    c.ep[i] = found;
    c.eo[i] = ori;
  }
  return c;
}

// --- Move tables and pruning tables (built once, deterministically) ---
function buildMoveTable(size, setter, getter) {
  const table = new Array(size);
  for (let v = 0; v < size; v++) {
    const c = identityCubie();
    setter(c, v);
    const row = new Array(18);
    for (let m = 0; m < 18; m++) row[m] = getter(multiply(c, MOVES18[m]));
    table[v] = row;
  }
  return table;
}

function bfsPrune(sizeA, sizeB, moveA, moveB, moves, goalA, goalB) {
  const dist = new Int16Array(sizeA * sizeB).fill(-1);
  const queue = [goalA * sizeB + goalB];
  dist[queue[0]] = 0;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const a = Math.floor(cur / sizeB);
    const b = cur % sizeB;
    const d = dist[cur] + 1;
    for (const m of moves) {
      const na = moveA[a][m];
      const nb = moveB[b][m];
      const nidx = na * sizeB + nb;
      if (dist[nidx] === -1) {
        dist[nidx] = d;
        queue.push(nidx);
      }
    }
  }
  return dist;
}

const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const twistMove = buildMoveTable(2187, setTwist, getTwist);
const flipMove = buildMoveTable(2048, setFlip, getFlip);
const sliceMove = buildMoveTable(495, setSlice, getSlice);
const cornerMove = buildMoveTable(40320, setCornerPerm, getCornerPerm);
const udEdgeMove = buildMoveTable(40320, setUDEdgePerm, getUDEdgePerm);
const sliceEdgeMove = buildMoveTable(24, setSliceEdgePerm, getSliceEdgePerm);

const pruneTwistSlice = bfsPrune(2187, 495, twistMove, sliceMove, ALL_MOVES, 0, GOAL_SLICE);
const pruneFlipSlice = bfsPrune(2048, 495, flipMove, sliceMove, ALL_MOVES, 0, GOAL_SLICE);
const pruneCornerSlice = bfsPrune(40320, 24, cornerMove, sliceEdgeMove, PHASE2_MOVES, 0, 0);
const pruneUDEdgeSlice = bfsPrune(40320, 24, udEdgeMove, sliceEdgeMove, PHASE2_MOVES, 0, 0);

function heuristic1(twist, flip, slice) {
  const a = pruneTwistSlice[twist * 495 + slice];
  const b = pruneFlipSlice[flip * 495 + slice];
  return Math.max(a, b);
}
function heuristic2(corner, ud, sliceEdge) {
  const a = pruneCornerSlice[corner * 24 + sliceEdge];
  const b = pruneUDEdgeSlice[ud * 24 + sliceEdge];
  return Math.max(a, b);
}

// --- Search ---
let nodeCount = 0;
let budgetExhausted = false;
let bestMoves = null;
let bestLen = Infinity;

function moveAllowed(face, lastFace, secondLastFace) {
  if (lastFace === -1) return true;
  if (face === lastFace) return false;
  if (face === OPPOSITE_FACE[lastFace] && face < lastFace) return false;
  if (secondLastFace !== -1 && face === secondLastFace && lastFace === OPPOSITE_FACE[face]) return false;
  return true;
}

function dfsPhase2(corner, ud, sliceEdge, remaining, path, lastFace, secondLastFace) {
  if (budgetExhausted) return null;
  nodeCount++;
  if (nodeCount >= NODE_BUDGET) {
    budgetExhausted = true;
    return null;
  }
  const h = heuristic2(corner, ud, sliceEdge);
  if (h === 0) return path.slice();
  if (remaining === 0 || h > remaining) return null;
  for (const m of PHASE2_MOVES) {
    const face = Math.floor(m / 3);
    if (!moveAllowed(face, lastFace, secondLastFace)) continue;
    path.push(m);
    const found = dfsPhase2(
      cornerMove[corner][m],
      udEdgeMove[ud][m],
      sliceEdgeMove[sliceEdge][m],
      remaining - 1,
      path,
      face,
      lastFace
    );
    path.pop();
    if (found) return found;
    if (budgetExhausted) return null;
  }
  return null;
}

function searchPhase2(corner, ud, sliceEdge, maxDepth) {
  const h = heuristic2(corner, ud, sliceEdge);
  for (let limit = h; limit <= maxDepth; limit++) {
    const found = dfsPhase2(corner, ud, sliceEdge, limit, [], -1, -1);
    if (found) return found;
    if (budgetExhausted) return null;
  }
  return null;
}

function tryPhase2(initialCubie, phase1Path) {
  let c = initialCubie;
  for (const m of phase1Path) c = multiply(c, MOVES18[m]);
  const corner = getCornerPerm(c);
  const ud = getUDEdgePerm(c);
  const sliceEdge = getSliceEdgePerm(c);
  const maxPhase2 = bestLen === Infinity ? 18 : bestLen - phase1Path.length - 1;
  if (maxPhase2 < 0) return;
  if (heuristic2(corner, ud, sliceEdge) > maxPhase2) return;
  const sol2 = searchPhase2(corner, ud, sliceEdge, maxPhase2);
  if (sol2) {
    const total = phase1Path.concat(sol2);
    if (total.length < bestLen) {
      bestMoves = total;
      bestLen = total.length;
    }
  }
}

function dfsPhase1(initialCubie, twist, flip, slice, remaining, path, lastFace, secondLastFace) {
  if (budgetExhausted) return;
  nodeCount++;
  if (nodeCount >= NODE_BUDGET) {
    budgetExhausted = true;
    return;
  }
  const h = heuristic1(twist, flip, slice);
  if (h === 0) {
    tryPhase2(initialCubie, path);
    return;
  }
  if (remaining === 0 || h > remaining) return;
  // Even the most optimistic completion cannot beat the incumbent: prune.
  if (bestLen !== Infinity && path.length + h >= bestLen) return;
  for (let m = 0; m < 18; m++) {
    const face = Math.floor(m / 3);
    if (!moveAllowed(face, lastFace, secondLastFace)) continue;
    path.push(m);
    dfsPhase1(
      initialCubie,
      twistMove[twist][m],
      flipMove[flip][m],
      sliceMove[slice][m],
      remaining - 1,
      path,
      face,
      lastFace
    );
    path.pop();
    if (budgetExhausted) return;
  }
}

function simplifyMoves(moves) {
  const out = [];
  for (const m of moves) {
    const face = Math.floor(m / 3);
    const power = (m % 3) + 1;
    if (out.length > 0) {
      const last = out[out.length - 1];
      if (Math.floor(last / 3) === face) {
        const combined = ((last % 3) + 1 + power) % 4;
        out.pop();
        if (combined !== 0) out.push(face * 3 + (combined - 1));
        continue;
      }
    }
    out.push(m);
  }
  return out;
}

function solveCubie(cubie) {
  nodeCount = 0;
  budgetExhausted = false;
  bestMoves = null;
  bestLen = Infinity;
  const twist = getTwist(cubie);
  const flip = getFlip(cubie);
  const slice = getSlice(cubie);
  const h0 = heuristic1(twist, flip, slice);
  if (h0 === 0 && getCornerPerm(cubie) === 0 && getUDEdgePerm(cubie) === 0 && getSliceEdgePerm(cubie) === 0) {
    return [];
  }
  for (let d1 = h0; d1 <= 12; d1++) {
    if (bestLen !== Infinity && d1 >= bestLen) break;
    dfsPhase1(cubie, twist, flip, slice, d1, [], -1, -1);
    if (budgetExhausted) break;
  }
  if (!bestMoves) throw new Error("no solution found within node budget");
  return simplifyMoves(bestMoves);
}

function moveToString(m) {
  return FACE_LETTERS[Math.floor(m / 3)] + POWER_SUFFIX[m % 3];
}

function main() {
  const inputRoot = process.argv[2] || "/input";
  const outputRoot = process.argv[3] || "/output";
  let ids = [];
  try {
    const entries = fs.readdirSync(inputRoot, { withFileTypes: true });
    ids = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .filter((n) => fs.existsSync(path.join(inputRoot, n, "cube.txt")))
      .sort();
  } catch (e) {
    ids = [];
  }
  if (ids.length === 0) {
    ids = ["i001", "i002", "i003", "i004", "i005", "i006", "i007", "i008", "i009", "i010"];
  }
  for (const id of ids) {
    const inPath = path.join(inputRoot, id, "cube.txt");
    const text = fs.readFileSync(inPath, "utf8");
    const cubie = parseCube(text);
    const solution = solveCubie(cubie);
    const outDir = path.join(outputRoot, id);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "solution.txt"), solution.map(moveToString).join(" "));
  }
}

main();
