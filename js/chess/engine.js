// Máy chơi cờ cho tab Cờ Vua — chạy 100% trên máy người chơi (trong Web Worker, xem engine-worker.js).
//
// Negamax + cắt tỉa Alpha-Beta, tìm sâu dần theo thời gian (iterative deepening), bảng chuyển vị,
// tìm tiếp các nước ăn quân ở lá (quiescence, để máy không "thí quân" ngớ ngẩn), sắp xếp nước đi
// (nước trong bảng → ăn quân MVV-LVA → phong cấp → nước "sát thủ"), cộng điểm vị trí quân
// (Piece-Square Tables, bảng "Simplified Evaluation Function" của Tomasz Michniewski).
//
// Dùng chess.js để sinh nước đi. Để nhanh, gọi thẳng các hàm nội bộ _moves/_makeMove/_undoMove
// (không tạo ký hiệu SAN cho từng nước) — ổn định vì thư viện được để cố định trong vendor/chess-1.4.0.js.
import { Chess } from '../../vendor/chess-1.4.0.js';

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// Bảng điểm vị trí, nhìn từ phía Trắng: hàng đầu là hàng 8, ô đầu là a8 (đúng thứ tự ô 0x88 của chess.js).
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20],
  kEnd: [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50],
};

/** Ba mức của máy. noise: chọn ngẫu nhiên giữa các nước kém nước tốt nhất không quá ngần ấy điểm. */
export const LEVELS = {
  easy: { maxDepth: 1, timeMs: 400, noise: 60, randomRate: 0.3, quiesce: 2 },
  medium: { maxDepth: 3, timeMs: 1200, noise: 12, randomRate: 0, quiesce: 6 },
  hard: { maxDepth: 12, timeMs: 1500, noise: 0, randomRate: 0, quiesce: 10 },
};

const MATE = 100000;
const INF = 1e9;
const STOP = Symbol('hết giờ');
const FILES = 'abcdefgh';
const sqName = (i) => FILES[i & 7] + (8 - (i >> 4));
const idx64 = (i, color) => (color === 'w' ? (i >> 4) * 8 + (i & 7) : (7 - (i >> 4)) * 8 + (i & 7));
const moveKey = (m) => m.from * 128 + m.to + (m.promotion ? 1 << 16 : 0);

/** Điểm thế cờ (centipawn) theo phía đang đi. */
export function evaluate(c) {
  const B = c._board;
  let mg = 0, bishops = { w: 0, b: 0 }, heavy = 0, queens = 0;
  let wk = -1, bk = -1;
  for (let i = 0; i < 120; i++) {
    if (i & 0x88) { i += 7; continue; }
    const p = B[i];
    if (!p) continue;
    if (p.type === 'k') { if (p.color === 'w') wk = i; else bk = i; continue; }
    const s = VAL[p.type] + PST[p.type][idx64(i, p.color)];
    mg += p.color === 'w' ? s : -s;
    if (p.type === 'b') bishops[p.color]++;
    if (p.type !== 'p') heavy += VAL[p.type];
    if (p.type === 'q') queens++;
  }
  const endgame = queens === 0 || heavy <= 1300 * 2 - 900;
  const KT = endgame ? PST.kEnd : PST.k;
  if (wk >= 0) mg += KT[idx64(wk, 'w')];
  if (bk >= 0) mg -= KT[idx64(bk, 'b')];
  if (bishops.w >= 2) mg += 30;
  if (bishops.b >= 2) mg -= 30;
  return c._turn === 'w' ? mg : -mg;
}

/**
 * Tìm nước đi. fen: thế cờ hiện tại; history: các nước đã đi từ đầu ván ("e2e4", "e7e8q"…), để máy
 * tránh / tìm hoà do lặp lại. Trả về { from, to, promotion, score, depth, nodes } hoặc null khi hết nước.
 */
export function think({ fen, history = [], level = 'medium', startFen } = {}) {
  const L = LEVELS[level] || LEVELS.medium;
  const c = new Chess(startFen || undefined);
  const seen = [c._hash];
  let replayOk = true;
  for (const u of history) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); seen.push(c._hash); }
    catch { replayOk = false; break; }
  }
  if (!replayOk || (fen && c.fen() !== fen)) { c.load(fen); seen.length = 0; seen.push(c._hash); }

  const rootMoves = c._moves({ legal: true });
  if (!rootMoves.length) return null;
  const out = (m, extra = {}) => ({ from: sqName(m.from), to: sqName(m.to), promotion: m.promotion || undefined, ...extra });
  if (rootMoves.length === 1) return out(rootMoves[0], { score: 0, depth: 0, nodes: 0 });
  if (L.randomRate && Math.random() < L.randomRate) {
    return out(rootMoves[Math.floor(Math.random() * rootMoves.length)], { score: 0, depth: 0, nodes: 0, random: true });
  }

  const deadline = Date.now() + L.timeMs;
  const tt = new Map();
  const killers = [];
  const path = [];
  let nodes = 0;

  const isRepeat = () => {
    const h = c._hash;
    for (let k = path.length - 2; k >= 0; k -= 2) if (path[k] === h) return true;
    for (let k = seen.length - 1; k >= 0; k--) if (seen[k] === h) return true;
    return false;
  };
  const order = (moves, ttMove, ply) => {
    const k1 = killers[ply]?.[0], k2 = killers[ply]?.[1];
    for (const m of moves) {
      const key = moveKey(m);
      m.o = key === ttMove ? 1e7
        : m.captured ? 1e6 + 10 * VAL[m.captured] - VAL[m.piece]
          : m.promotion ? 9e5 + VAL[m.promotion]
            : key === k1 ? 8e5 : key === k2 ? 7e5 : 0;
    }
    return moves.sort((a, b) => b.o - a.o);
  };

  function quiesce(alpha, beta, ply, qdepth) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw STOP;
    const stand = evaluate(c);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qdepth <= 0) return alpha;
    const caps = order(c._moves({ legal: true }).filter((m) => m.captured || m.promotion), 0, 63);
    for (const m of caps) {
      // cắt nhánh "ăn cũng không đủ gỡ"
      if (!m.promotion && stand + VAL[m.captured] + 200 < alpha) continue;
      c._makeMove(m);
      const s = -quiesce(-beta, -alpha, ply + 1, qdepth - 1);
      c._undoMove();
      if (s >= beta) return beta;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }

  function negamax(depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw STOP;
    if (ply > 0 && (c._halfMoves >= 100 || isRepeat())) return 0;
    const inCheck = c._isKingAttacked(c._turn);
    if (inCheck && ply < 40) depth++; // đang bị chiếu: tính thêm một nước
    if (depth <= 0) return quiesce(alpha, beta, ply, L.quiesce);
    const key = c._hash;
    const hit = tt.get(key);
    if (hit && hit.depth >= depth) {
      if (hit.flag === 0) return hit.score;
      if (hit.flag === 1 && hit.score >= beta) return hit.score;
      if (hit.flag === -1 && hit.score <= alpha) return hit.score;
    }
    const moves = c._moves({ legal: true });
    if (!moves.length) return inCheck ? -MATE + ply : 0;
    order(moves, hit?.move, ply);
    const a0 = alpha;
    let best = -INF, bestMove = 0;
    path.push(key);
    try {
      for (const m of moves) {
        c._makeMove(m);
        let s;
        try { s = -negamax(depth - 1, -beta, -alpha, ply + 1); } finally { c._undoMove(); }
        if (s > best) { best = s; bestMove = moveKey(m); }
        if (s > alpha) alpha = s;
        if (alpha >= beta) {
          if (!m.captured) {
            const k = killers[ply] || (killers[ply] = [0, 0]);
            if (k[0] !== bestMove) { k[1] = k[0]; k[0] = bestMove; }
          }
          break;
        }
      }
    } finally { path.pop(); }
    if (tt.size > 300000) tt.clear();
    tt.set(key, { depth, score: best, flag: best <= a0 ? -1 : best >= beta ? 1 : 0, move: bestMove });
    return best;
  }

  // Gốc: tính điểm chính xác cho mọi nước kém nước tốt nhất không quá `noise`, rồi chọn ngẫu nhiên trong số đó.
  let result = null;
  let prevBest = 0;
  for (let depth = 1; depth <= L.maxDepth; depth++) {
    try {
      order(rootMoves, prevBest, 0);
      let best = -INF;
      const scored = [];
      for (const m of rootMoves) {
        c._makeMove(m);
        let s;
        try { s = -negamax(depth - 1, -INF, -(best - L.noise - 1), 1); } finally { c._undoMove(); }
        scored.push([m, s]);
        if (s > best) best = s;
      }
      const good = scored.filter(([, s]) => s >= best - L.noise);
      const [pick, sc] = good[Math.floor(Math.random() * good.length)];
      const top = scored.find(([, s]) => s === best)[0];
      prevBest = moveKey(top);
      // đưa nước tốt nhất lên đầu cho lượt sâu hơn
      rootMoves.sort((a, b) => (moveKey(b) === prevBest) - (moveKey(a) === prevBest));
      result = out(pick, { score: sc, depth, nodes });
      if (Math.abs(best) > MATE - 100) break; // đã thấy chiếu hết
    } catch (e) {
      if (e !== STOP) throw e;
      break;
    }
    if (Date.now() > deadline - L.timeMs * 0.45) break; // lượt sau chắc chắn không kịp
  }
  return result || out(rootMoves[0], { score: 0, depth: 0, nodes });
}
