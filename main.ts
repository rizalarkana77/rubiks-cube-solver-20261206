// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
// Reads /input/<id>/cube.txt (54-letter facelet string, Kociemba order) for
// i001..i010 and writes /output/<id>/solution.txt (space-separated moves).
// Node 22, standard library only. Deterministic: search budgets are node
// counts, never the clock. Optional argv[2]/argv[3] override input/output
// roots for local testing; the grader passes no arguments.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

// Rubik's Cube solver — Kociemba two-phase with improvement search.
// Plain JavaScript (Node 22, no dependencies). Deterministic: search budgets
// are counted in nodes, never by the clock.
//
// Facelet order (Kociemba): U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9.
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7)
// Edges:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11)
// Moves:   face*3+power, faces U R F D L B (0..5), power 0=CW 1=half 2=CCW.

"use strict";

// ---------- static definitions ----------

const CORNER_FACELET = [
  [8, 9, 20],   // URF: U9 R1 F3
  [6, 18, 38],  // UFL: U7 F1 L3
  [0, 36, 47],  // ULB: U1 L1 B3
  [2, 45, 11],  // UBR: U3 B1 R3
  [29, 26, 15], // DFR: D3 F9 R7
  [27, 44, 24], // DLF: D1 L9 F7
  [33, 53, 42], // DBL: D7 B9 L7
  [35, 17, 51], // DRB: D9 R9 B7
];
const CORNER_COLOR = [
  ["U", "R", "F"], ["U", "F", "L"], ["U", "L", "B"], ["U", "B", "R"],
  ["D", "F", "R"], ["D", "L", "F"], ["D", "B", "L"], ["D", "R", "B"],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],   // UR UF UL UB
  [32, 16], [28, 25], [30, 43], [34, 52], // DR DF DL DB
  [23, 12], [21, 41], [50, 39], [48, 14], // FR FL BL BR
];
const EDGE_COLOR = [
  ["U", "R"], ["U", "F"], ["U", "L"], ["U", "B"],
  ["D", "R"], ["D", "F"], ["D", "L"], ["D", "B"],
  ["F", "R"], ["F", "L"], ["B", "L"], ["B", "R"],
];

// Basic cubie moves (state after applying the move to a solved cube).
const BASIC_MOVES = [
  { cp: [3,0,1,2,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // U
  { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2], ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // R
  { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0], ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] }, // F
  { cp: [0,1,2,3,5,6,7,4], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // D
  { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0], ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // L
  { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1], ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] }, // B
];

const FACE_NAMES = ["U", "R", "F", "D", "L", "B"];
const MOVE_TOKENS = [];
for (let f = 0; f < 6; f++) for (const suf of ["", "2", "'"]) MOVE_TOKENS.push(FACE_NAMES[f] + suf);

// ---------- cubie arithmetic ----------

function identityCubie() {
  return {
    cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0],
    ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0],
  };
}
function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Apply move m (a cubie) to state s, in place: result[i] uses s at m's indices.
function applyMoveInPlace(s, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const j = m.cp[i]; cp[i] = s.cp[j]; co[i] = (s.co[j] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const j = m.ep[i]; ep[i] = s.ep[j]; eo[i] = (s.eo[j] + m.eo[i]) & 1; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function inverseCubie(c) {
  const r = identityCubie();
  for (let i = 0; i < 8; i++) { r.cp[c.cp[i]] = i; r.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[c.ep[i]] = i; r.eo[c.ep[i]] = c.eo[i]; }
  return r;
}

// All 18 moves as cubies.
const MOVES = [];
for (let f = 0; f < 6; f++) {
  let cur = identityCubie();
  for (let p = 0; p < 3; p++) { applyMoveInPlace(cur, BASIC_MOVES[f]); MOVES.push(cloneCubie(cur)); }
}

// ---------- facelet conversion ----------

function faceletToCubie(str) {
  const c = identityCubie();
  const F = str.split("");
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3) {
      const col = F[CORNER_FACELET[i][ori]];
      if (col === "U" || col === "D") break;
      ori++;
    }
    if (ori === 3) throw new Error("bad corner at " + i);
    c.co[i] = ori;
    const col1 = F[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = F[CORNER_FACELET[i][(ori + 2) % 3]];
    let found = -1;
    for (let j = 0; j < 8; j++) if (CORNER_COLOR[j][1] === col1 && CORNER_COLOR[j][2] === col2) { found = j; break; }
    if (found < 0) throw new Error("unknown corner colors " + col1 + col2);
    c.cp[i] = found;
  }
  for (let i = 0; i < 12; i++) {
    const a = F[EDGE_FACELET[i][0]], b = F[EDGE_FACELET[i][1]];
    let found = -1, ori = 0;
    for (let j = 0; j < 12; j++) {
      if (EDGE_COLOR[j][0] === a && EDGE_COLOR[j][1] === b) { found = j; ori = 0; break; }
      if (EDGE_COLOR[j][0] === b && EDGE_COLOR[j][1] === a) { found = j; ori = 1; break; }
    }
    if (found < 0) throw new Error("unknown edge colors " + a + b);
    c.ep[i] = found; c.eo[i] = ori;
  }
  return c;
}
function cubieToFacelet(c) {
  const F = new Array(54);
  const centers = [4, 13, 22, 31, 40, 49];
  for (let i = 0; i < 6; i++) F[centers[i]] = FACE_NAMES[i];
  for (let i = 0; i < 8; i++) {
    const cubie = c.cp[i], ori = c.co[i];
    for (let n = 0; n < 3; n++) F[CORNER_FACELET[i][(n + ori) % 3]] = CORNER_COLOR[cubie][n];
  }
  for (let i = 0; i < 12; i++) {
    const cubie = c.ep[i], ori = c.eo[i];
    for (let n = 0; n < 2; n++) F[EDGE_FACELET[i][(n + ori) % 2]] = EDGE_COLOR[cubie][n];
  }
  return F.join("");
}
const SOLVED_FACELET = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";

// ---------- coordinates ----------

const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM.push(new Array(13).fill(0)); BINOM[n][0] = 1; for (let k = 1; k <= n; k++) BINOM[n][k] = BINOM[n-1][k-1] + BINOM[n-1][k]; }
function cnk(n, k) { return (k < 0 || k > n) ? 0 : BINOM[n][k]; }
const FACT = [1,1,2,6,24,120,720,5040,40320];

function getTwist(c) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
function setTwist(c, t) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}
function getFlip(c) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i]; return f; }
function setFlip(c, f) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = f & 1; sum += c.eo[i]; f >>= 1; }
  c.eo[11] = sum & 1;
}
function getSlice(c) {
  // Kociemba ranking: 0 when slice edges (8..11) sit in slice positions 8..11.
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return cnk(11 - pos[0], 4) + cnk(11 - pos[1], 3) + cnk(11 - pos[2], 2) + cnk(11 - pos[3], 1);
}
const SLICE_POSITIONS = (() => {
  const table = new Array(495);
  for (let p0 = 0; p0 < 12; p0++) for (let p1 = p0 + 1; p1 < 12; p1++)
    for (let p2 = p1 + 1; p2 < 12; p2++) for (let p3 = p2 + 1; p3 < 12; p3++) {
      const idx = cnk(11 - p0, 4) + cnk(11 - p1, 3) + cnk(11 - p2, 2) + cnk(11 - p3, 1);
      table[idx] = [p0, p1, p2, p3];
    }
  return table;
})();
function setSlice(c, s) {
  const pos = SLICE_POSITIONS[s];
  const rest = [0,1,2,3,4,5,6,7];
  let ri = 0, si = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = (si < 4 && pos[si] === i) ? 8 + (si++) : rest[ri++];
}
function getSlicePerm(c) {
  const p = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  let r = 0;
  for (let i = 0; i < 4; i++) { let cnt = 0; for (let j = i + 1; j < 4; j++) if (p[j] < p[i]) cnt++; r += cnt * FACT[3 - i]; }
  return r;
}
function setSlicePerm(c, r) {
  const avail = [0, 1, 2, 3];
  for (let i = 0; i < 4; i++) { const f = FACT[3 - i]; const idx = (r / f) | 0; r -= idx * f; c.ep[8 + i] = 8 + avail.splice(idx, 1)[0]; }
}
function getCornerPerm(c) {
  let r = 0;
  for (let i = 0; i < 8; i++) { let cnt = 0; for (let j = i + 1; j < 8; j++) if (c.cp[j] < c.cp[i]) cnt++; r += cnt * FACT[7 - i]; }
  return r;
}
function setCornerPerm(c, r) {
  const avail = [0,1,2,3,4,5,6,7];
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const idx = (r / f) | 0; r -= idx * f; c.cp[i] = avail.splice(idx, 1)[0]; }
}
function getEdgePerm(c) {
  let r = 0;
  for (let i = 0; i < 8; i++) { let cnt = 0; for (let j = i + 1; j < 8; j++) if (c.ep[j] < c.ep[i]) cnt++; r += cnt * FACT[7 - i]; }
  return r;
}
function setEdgePerm(c, r) {
  const avail = [0,1,2,3,4,5,6,7];
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const idx = (r / f) | 0; r -= idx * f; c.ep[i] = avail.splice(idx, 1)[0]; }
  for (let i = 8; i < 12; i++) c.ep[i] = i;
}

// ---------- move tables + pruning tables (built once) ----------

const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildMoveTable(size, setter, getter, moves) {
  const table = new Int32Array(size * moves.length);
  const c = identityCubie();
  for (let v = 0; v < size; v++) {
    for (let mi = 0; mi < moves.length; mi++) {
      const cc = identityCubie(); setter(cc, v); applyMoveInPlace(cc, MOVES[moves[mi]]);
      table[v * moves.length + mi] = getter(cc);
    }
  }
  return table;
}
function buildPruning(sizeA, sizeB, moveTableA, moveTableB, moves) {
  const table = new Int8Array(sizeA * sizeB).fill(-1);
  const queue = new Int32Array(sizeA * sizeB);
  let qh = 0, qt = 0;
  table[0] = 0; queue[qt++] = 0;
  while (qh < qt) {
    const cur = queue[qh++];
    const a = (cur / sizeB) | 0, b = cur % sizeB;
    const d = table[cur] + 1;
    for (let mi = 0; mi < moves.length; mi++) {
      const na = moveTableA[a * moves.length + mi];
      const nb = moveTableB[b * moves.length + mi];
      const nidx = na * sizeB + nb;
      if (table[nidx] < 0) { table[nidx] = d; queue[qt++] = nidx; }
    }
  }
  return table;
}

let twistMove, flipMove, sliceMove, cornerMove2, edgeMove2, slicePermMove2;
let twistSlicePrun, flipSlicePrun, cornerSlicePrun, edgeSlicePrun;
let tablesReady = false;

function initTables() {
  if (tablesReady) return;
  const allMoves = Array.from({ length: 18 }, (_, i) => i);
  twistMove = buildMoveTable(2187, setTwist, getTwist, allMoves);
  flipMove = buildMoveTable(2048, setFlip, getFlip, allMoves);
  sliceMove = buildMoveTable(495, setSlice, getSlice, allMoves);
  cornerMove2 = buildMoveTable(40320, setCornerPerm, getCornerPerm, PHASE2_MOVES);
  edgeMove2 = buildMoveTable(40320, setEdgePerm, getEdgePerm, PHASE2_MOVES);
  slicePermMove2 = buildMoveTable(24, setSlicePerm, getSlicePerm, PHASE2_MOVES);
  twistSlicePrun = buildPruning(2187, 495, twistMove, sliceMove, allMoves);
  flipSlicePrun = buildPruning(2048, 495, flipMove, sliceMove, allMoves);
  cornerSlicePrun = buildPruning(40320, 24, cornerMove2, slicePermMove2, PHASE2_MOVES);
  edgeSlicePrun = buildPruning(40320, 24, edgeMove2, slicePermMove2, PHASE2_MOVES);
  tablesReady = true;
}

// ---------- search ----------

function moveAllowed(face, lastFace) {
  if (lastFace < 0) return true;
  if (face === lastFace) return false;
  if (face % 3 === lastFace % 3 && face < lastFace) return false; // canonical opposite-face order
  return true;
}

function phase1DFS(twist, flip, slice, depthLeft, lastFace, path, budget, onSolution) {
  if (budget.n > budget.limit) return;
  budget.n++;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === 0) onSolution(path.slice());
    return;
  }
  const lb = Math.max(twistSlicePrun[twist * 495 + slice], flipSlicePrun[flip * 495 + slice]);
  if (lb > depthLeft) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    path.push(m);
    phase1DFS(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m],
      depthLeft - 1, face, path, budget, onSolution);
    path.pop();
    if (budget.n > budget.limit) return;
  }
}

function phase2DFS(corner, edge, slicePerm, depthLeft, lastFace, path, budget) {
  if (budget.n > budget.limit) return null;
  budget.n++;
  if (depthLeft === 0) {
    return (corner === 0 && edge === 0 && slicePerm === 0) ? path.slice() : null;
  }
  const lb = Math.max(cornerSlicePrun[corner * 24 + slicePerm], edgeSlicePrun[edge * 24 + slicePerm]);
  if (lb > depthLeft) return null;
  for (let mi = 0; mi < PHASE2_MOVES.length; mi++) {
    const m = PHASE2_MOVES[mi];
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    path.push(m);
    const r = phase2DFS(cornerMove2[corner * 10 + mi], edgeMove2[edge * 10 + mi], slicePermMove2[slicePerm * 10 + mi],
      depthLeft - 1, face, path, budget);
    path.pop();
    if (r) return r;
    if (budget.n > budget.limit) return null;
  }
  return null;
}

function phase2Solve(corner, edge, slicePerm, maxDepth, budget) {
  const lb = Math.max(cornerSlicePrun[corner * 24 + slicePerm], edgeSlicePrun[edge * 24 + slicePerm]);
  for (let d = lb; d <= maxDepth; d++) {
    const r = phase2DFS(corner, edge, slicePerm, d, -1, [], budget);
    if (r) return r;
    if (budget.n > budget.limit) return null;
  }
  return null;
}

function solveCubie(c, nodeBudget) {
  initTables();
  if (isSolved(c)) return [];
  const twist = getTwist(c), flip = getFlip(c), slice = getSlice(c);
  const lb1 = Math.max(twistSlicePrun[twist * 495 + slice], flipSlicePrun[flip * 495 + slice]);
  const budget = { n: 0, limit: nodeBudget };
  let best = null, bestLen = Infinity;

  for (let d1 = lb1; d1 <= 12; d1++) {
    if (d1 >= bestLen) break;
    phase1DFS(twist, flip, slice, d1, -1, [], budget, (p1) => {
      if (best !== null && budget.n > budget.limit) return;
      const c2 = cloneCubie(c);
      for (const m of p1) applyMoveInPlace(c2, MOVES[m]);
      const corner = getCornerPerm(c2), edge = getEdgePerm(c2), sp = getSlicePerm(c2);
      const lb2 = Math.max(cornerSlicePrun[corner * 24 + sp], edgeSlicePrun[edge * 24 + sp]);
      if (d1 + lb2 >= bestLen) return;
      const maxD2 = best === null ? 18 : Math.min(18, bestLen - d1 - 1);
      const p2 = phase2Solve(corner, edge, sp, maxD2, budget);
      if (p2 && d1 + p2.length < bestLen) { best = p1.concat(p2); bestLen = best.length; }
    });
    if (best !== null && budget.n > budget.limit) break;
  }

  if (best === null) {
    // Fallback with no budget: shortest phase 1, then phase 2 IDA* to any depth.
    const big = { n: 0, limit: Infinity };
    let p1found = null;
    for (let d1 = lb1; d1 <= 12 && !p1found; d1++) {
      phase1DFS(twist, flip, slice, d1, -1, [], big, (p1) => { if (!p1found) p1found = p1; });
    }
    const c2 = cloneCubie(c);
    for (const m of p1found) applyMoveInPlace(c2, MOVES[m]);
    const p2 = phase2Solve(getCornerPerm(c2), getEdgePerm(c2), getSlicePerm(c2), 18, big);
    best = p2 ? p1found.concat(p2) : p1found;
  }
  return best;
}

function invertSolution(moves) {
  const INV_POWER = [2, 1, 0]; // CW->CCW, half->half, CCW->CW
  return moves.slice().reverse().map((m) => {
    const face = (m / 3) | 0, power = m % 3;
    return face * 3 + INV_POWER[power];
  });
}

function solveFacelet(str, nodeBudget) {
  const c = faceletToCubie(str.trim());
  const direct = solveCubie(c, nodeBudget);
  if (direct.length === 0) return direct;
  const inv = solveCubie(inverseCubie(c), nodeBudget);
  const invSol = invertSolution(inv);
  return invSol.length < direct.length ? invSol : direct;
}

function movesToString(moves) {
  return moves.map((m) => MOVE_TOKENS[m]).join(" ");
}

// ---------- entry point ----------

const NODE_BUDGET = 5000000;
const inputRoot = process.argv[2] ?? "/input";
const outputRoot = process.argv[3] ?? "/output";

initTables();
for (let i = 1; i <= 10; i++) {
  const id = "i" + String(i).padStart(3, "0");
  const inPath = join(inputRoot, id, "cube.txt");
  let answer = "";
  try {
    if (existsSync(inPath)) {
      const str = readFileSync(inPath, "utf8").trim();
      if (str.length === 54) answer = movesToString(solveFacelet(str, NODE_BUDGET));
    }
  } catch {
    answer = "";
  }
  const outDir = join(outputRoot, id);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "solution.txt"), answer);
}
