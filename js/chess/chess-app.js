// Tab "Cờ Vua": chơi với máy (máy nghĩ trong Web Worker, chạy hoàn toàn trên máy em) hoặc chơi online
// với bạn bằng mã phòng 4 số (Cloudflare Durable Object — xem worker/co-vua.js). Chỉ nạp khi mở #co-vua,
// không ảnh hưởng các phần khác của ứng dụng.
import { Chess } from '../../vendor/chess-1.4.0.js';
import { Board } from './board.js';
import { createRoom, joinRoom, connect, savedRoom, forgetRoom } from './online.js';
import { primeAudio, celebrate } from './celebrate.js';

const Q = new URL(import.meta.url).search; // "?v=…" khi đã đóng dấu phiên bản → tệp phụ cũng lấy đúng bản
const KEY_PVE = 'gdtc-co-vua-may';
const KEY_NAME = 'gdtc-co-vua-ten';
const KEY_REC = 'gdtc-co-vua-ky-luc'; // thắng máy nhanh nhất (ít nước nhất) theo từng mức
const PIECE_NAME = { p: 'Tốt', n: 'Mã', b: 'Tượng', r: 'Xe', q: 'Hậu', k: 'Vua' };
/** 75 giây → "1:15"; quá 1 giờ → "1:02:05". */
const fmtTime = (ms) => {
  const t = Math.max(0, Math.floor((ms || 0) / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const LEVEL_NAME = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' };
const COLOR_NAME = { w: 'Trắng', b: 'Đen' };
const PIECE_VI = { N: 'M', B: 'T', R: 'X', Q: 'H', K: 'V' };
const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* chế độ riêng tư */ } },
};
/** Ký hiệu nước đi kiểu Việt: M = Mã, T = Tượng, X = Xe, H = Hậu, V = Vua. */
const viSan = (san) => san.replace(/[NBRQK]/g, (c) => PIECE_VI[c]);
const uci = (m) => m.from + m.to + (m.promotion || '');
const replay = (moves) => {
  const g = new Chess();
  for (const u of moves) { try { g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; } }
  return g;
};

let ui = null; // chỉ dựng giao diện một lần

/** Gọi từ app.js mỗi khi vào #co-vua…; parts = phần sau "co-vua/" (vd ['vao','4829']). */
export function renderChess(view, parts = []) {
  if (!ui) ui = build(view);
  ui.enter(parts);
}

function loadCss() {
  if (document.getElementById('cv-css')) return;
  const l = document.createElement('link');
  l.id = 'cv-css'; l.rel = 'stylesheet'; l.href = new URL(`../../css/chess.css${Q}`, import.meta.url).href;
  document.head.append(l);
}

function build(view) {
  loadCss();
  view.innerHTML = `
  <div class="container cv">
    <div class="cv-head">
      <h1 id="chess-title" class="cv-title"><span aria-hidden="true">♞</span> Cờ Vua</h1>
      <div class="seg cv-mode" role="group" aria-label="Chế độ chơi">
        <button type="button" class="seg__btn" data-mode="pve" aria-pressed="true">🤖 Với máy</button>
        <button type="button" class="seg__btn" data-mode="online" aria-pressed="false">👥 Với bạn</button>
      </div>
      <button type="button" class="cv-iconbtn" data-share aria-label="Chia sẻ app" title="Chia sẻ app"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l-6.7 3.4a3 3 0 1 0 0 3.2L15 17a3 3 0 1 0 3-1z"/></svg></button>
    </div>
    <div class="cv-layout">
      <div class="cv-play">
        <div class="cv-bar" data-bar="top"></div>
        <div class="cv-wrap">
          <div class="cv-board-el"></div>
          <div class="cv-over" hidden></div>
        </div>
        <div class="cv-bar" data-bar="bottom"></div>
        <div class="cv-status"><span class="cv-clock" hidden title="Thời gian ván đấu"><span aria-hidden="true">⏱</span> <b>0:00</b></span><span class="cv-status__text" role="status" aria-live="polite"></span></div>
      </div>
      <div class="cv-side">
        <section class="cv-card cv-panel" data-panel="pve" aria-label="Chơi với máy">
          <div class="cv-field"><span class="cv-label">Em cầm</span>
            <div class="cv-chips" role="group" aria-label="Chọn phe">
              <button type="button" class="chip chip--sm" data-side="w"><span class="cv-dot cv-dot--w" aria-hidden="true"></span>Trắng</button>
              <button type="button" class="chip chip--sm" data-side="b"><span class="cv-dot cv-dot--b" aria-hidden="true"></span>Đen</button>
            </div></div>
          <div class="cv-field"><span class="cv-label">Mức</span>
            <div class="cv-chips" role="group" aria-label="Mức độ khó">
              <button type="button" class="chip chip--sm" data-level="easy">Dễ</button>
              <button type="button" class="chip chip--sm" data-level="medium">Trung bình</button>
              <button type="button" class="chip chip--sm" data-level="hard">Khó</button>
            </div></div>
          <div class="cv-actions">
            <button type="button" class="btn btn--ghost btn--small" data-act="undo">↶ Đi lại</button>
            <button type="button" class="btn btn--primary btn--small" data-act="new">Ván mới</button>
          </div>
        </section>
        <section class="cv-card cv-panel" data-panel="online" aria-label="Chơi với bạn" hidden></section>
        <details class="cv-card cv-moves-card" ${window.matchMedia?.('(min-width: 900px)').matches ? 'open' : ''}>
          <summary>Các nước đã đi</summary>
          <ol class="cv-moves" aria-label="Các nước đã đi"></ol>
          <p class="cv-hint small muted">Kí hiệu: M = Mã, T = Tượng, X = Xe, H = Hậu, V = Vua, x = ăn quân, + = chiếu, # = chiếu hết, O-O = nhập thành.<br>Hình quân cờ: bộ “cburnett” của Colin M.L. Burnett (CC BY-SA 3.0).</p>
        </details>
      </div>
    </div>
  </div>`;
  const $ = (s) => view.querySelector(s);
  const $$ = (s) => [...view.querySelectorAll(s)];
  const statusEl = $('.cv-status__text');
  const clockEl = $('.cv-clock');
  const overEl = $('.cv-over');
  const onlinePanel = $('[data-panel="online"]');

  // ------------------------------------------------------------------ trạng thái
  const saved = store.get(KEY_PVE) || {};
  const pve = {
    side: saved.side === 'b' ? 'b' : 'w',
    level: LEVEL_NAME[saved.level] ? saved.level : 'medium',
    game: replay(Array.isArray(saved.moves) ? saved.moves : []),
    elapsed: Number(saved.elapsed) || 0, // ms đã chơi (không tính lúc em rời tab / tắt màn hình)
    thinking: false, job: 0,
  };
  let newRecordKey = null; // ván vừa phá kỷ lục
  const on = { room: null, conn: null, state: null, game: new Chess(), link: 'idle', note: '', error: '', prefill: '' };
  let mode = 'pve';
  const seenOver = { pve: undefined, online: undefined }; // để chỉ chúc mừng khi VỪA thắng (không phải lúc mở lại ván cũ)
  const myName = () => { const v = store.get(KEY_NAME); return typeof v === 'string' ? v : ''; };
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);

  const game = () => (mode === 'pve' ? pve.game : on.game);
  const board = new Board($('.cv-board-el'), {
    game,
    canMove: (color) => {
      if (mode === 'pve') return !pve.thinking && !pve.game.isGameOver() && color === pve.side;
      const s = on.state;
      return Boolean(s && s.status === 'playing' && on.link === 'open' && color === s.you && on.game.turn() === s.you);
    },
    onMove: (m) => (mode === 'pve' ? pveMove(m) : onlineMove(m)),
  });

  // ------------------------------------------------------------------ máy chơi (Web Worker)
  let worker = null, workerBroken = false;
  const engine = () => {
    if (worker || workerBroken) return worker;
    try {
      worker = new Worker(new URL(`./engine-worker.js${Q}`, import.meta.url), { type: 'module' });
      worker.onerror = () => { workerBroken = true; worker = null; };
    } catch { workerBroken = true; }
    return worker;
  };
  function thinkOnce(job) {
    return new Promise((resolve) => {
      const w = engine();
      if (w) {
        const handler = (e) => { if (e.data?.id === job.id) { w.removeEventListener('message', handler); resolve(e.data.move || null); } };
        w.addEventListener('message', handler);
        w.postMessage(job);
        // trình duyệt quá cũ không chạy được Worker kiểu module → chuyển sang nghĩ ngay trên trang
        setTimeout(() => { if (workerBroken) { w.removeEventListener('message', handler); fallback(job).then(resolve); } }, 300);
      } else fallback(job).then(resolve);
    });
  }
  async function fallback(job) {
    const { think } = await import('./engine.js');
    await new Promise((r) => setTimeout(r, 30));
    return think({ ...job, level: job.level === 'hard' ? 'medium' : job.level });
  }
  async function aiTurn() {
    const g = pve.game;
    if (mode !== 'pve' || g.isGameOver() || g.turn() === pve.side || pve.thinking) return;
    pve.thinking = true;
    const id = ++pve.job;
    update();
    const t0 = performance.now();
    const move = await thinkOnce({ id, fen: g.fen(), history: g.history({ verbose: true }).map(uci), level: pve.level });
    const wait = 450 - (performance.now() - t0); // máy đi quá nhanh trông như "giật" — chờ một chút cho tự nhiên
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (id !== pve.job) return; // em đã bấm Đi lại / Ván mới trong lúc máy nghĩ
    pve.thinking = false;
    if (move) {
      try { g.move(move); board.last = { from: move.from, to: move.to }; } catch { /* nước không hợp lệ: bỏ qua */ }
    }
    savePve();
    update({ animate: move });
  }
  function pveMove(m) {
    primeAudio();
    try { pve.game.move(m); } catch { board.render(); return; }
    board.last = { from: m.from, to: m.to };
    savePve();
    update({ animate: m });
    setTimeout(aiTurn, 60);
  }
  const savePve = () => store.set(KEY_PVE, { side: pve.side, level: pve.level, moves: pve.game.history({ verbose: true }).map(uci), elapsed: Math.round(pve.elapsed) });
  function pveNew() {
    pve.job++; pve.thinking = false;
    pve.game = new Chess();
    pve.elapsed = 0;
    board.last = null; board.sel = null;
    savePve();
    update();
    setTimeout(aiTurn, 300);
  }
  function pveUndo() {
    const g = pve.game;
    pve.job++; pve.thinking = false;
    // lùi tới khi lại đến lượt em, và lùi ít nhất một nước của em
    let undone = 0;
    while (g.history().length && (undone === 0 || g.turn() !== pve.side)) {
      const m = g.undo();
      undone++;
      if (m && m.color === pve.side && g.turn() === pve.side) break;
    }
    const h = g.history({ verbose: true });
    board.last = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
    board.sel = null;
    savePve();
    update();
    setTimeout(aiTurn, 300);
  }

  // ------------------------------------------------------------------ chơi online
  function onlineMove(m) {
    const s = on.state;
    const ply = on.game.history().length;
    primeAudio();
    try { on.game.move(m); } catch { board.render(); return; }
    board.last = { from: m.from, to: m.to };
    on.conn?.send({ t: 'move', from: m.from, to: m.to, promotion: m.promotion, ply });
    if (s) s.drawOffer = null;
    update({ animate: m });
  }
  function onState(s) {
    const prev = on.state;
    const local = on.game.history({ verbose: true }).map(uci);
    let animate = null;
    if (local.join() !== s.moves.join()) {
      const grew = s.moves.length === local.length + 1 && s.moves.slice(0, -1).join() === local.join();
      on.game = replay(s.moves);
      const u = s.moves[s.moves.length - 1];
      if (grew && u) animate = { from: u.slice(0, 2), to: u.slice(2, 4) };
    }
    const u = s.moves[s.moves.length - 1];
    board.last = u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null;
    if (!prev || prev.you !== s.you) board.flipped = s.you === 'b'; // người vào cầm Đen → xoay bàn
    if (prev?.status === 'waiting' && s.status === 'playing') {
      on.note = `${s.names?.[s.you === 'w' ? 'b' : 'w'] || 'Bạn'} đã vào phòng. Bắt đầu thôi!`;
      navigator.vibrate?.([60, 40, 60]);
    }
    if (animate && s.status === 'playing') navigator.vibrate?.(30);
    if (s.now) on.clockOffset = s.now - Date.now(); // giờ máy chủ − giờ máy em
    on.state = s;
    on.error = '';
    if (mode === 'online') update({ animate }); else renderOnlinePanel();
  }
  function startConn(room) {
    on.conn?.close();
    on.room = room;
    on.state = null;
    on.game = new Chess();
    seenOver.online = undefined;
    board.last = null;
    board.flipped = room.color === 'b';
    on.conn = connect(room, {
      onState,
      onNote: (t) => { on.note = t; renderOnlinePanel(); },
      onGone: (msg) => { on.conn = null; on.room = null; on.state = null; on.error = msg; update(); },
      onStatus: (st) => { on.link = st; if (mode === 'online') update(); },
    });
    update();
  }
  /** Lấy tên em vừa nhập (bắt buộc khi tạo / vào phòng). Thiếu tên thì báo và đưa con trỏ vào ô tên. */
  function takeName() {
    const input = onlinePanel.querySelector('#cv-name');
    const name = cleanName(input ? input.value : myName());
    if (!name) {
      on.error = 'Em nhập tên trước nhé (để bạn biết ai đang chơi).';
      renderOnlinePanel();
      const i = onlinePanel.querySelector('#cv-name');
      i?.classList.add('is-invalid');
      i?.focus();
      return null;
    }
    store.set(KEY_NAME, name);
    return name;
  }
  async function doCreate(btn) {
    const name = takeName();
    if (!name) return;
    btn.disabled = true; on.error = '';
    try { startConn(await createRoom(name)); } catch (e) { on.error = e.message; update(); } finally { btn.disabled = false; }
  }
  async function doJoin(code, btn) {
    code = String(code || '').replace(/\D/g, '');
    const name = takeName();
    if (!name) { on.prefill = code; return; }
    if (!/^\d{4}$/.test(code)) { on.error = 'Mã phòng gồm đúng 4 chữ số.'; renderOnlinePanel(); return; }
    if (btn) btn.disabled = true;
    on.error = '';
    try { startConn(await joinRoom(code, name)); } catch (e) { on.error = e.message; on.prefill = code; update(); } finally { if (btn) btn.disabled = false; }
  }
  function leaveRoom() {
    const c = on.conn;
    c?.send({ t: 'leave' });
    setTimeout(() => c?.close(), 150);
    forgetRoom();
    on.conn = null; on.room = null; on.state = null; on.game = new Chess(); on.note = '';
    board.last = null; board.flipped = false;
    update();
  }
  const inviteLink = (code) => `${location.origin}${location.pathname}#co-vua/vao/${code}`;
  async function copy(text, btn) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.append(t); t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      t.remove();
    }
    const old = btn.textContent;
    btn.textContent = ok ? '✓ Đã sao chép' : 'Không sao chép được';
    setTimeout(() => { btn.textContent = old; }, 1600);
  }

  function renderOnlinePanel() {
    const s = on.state;
    const r = on.room;
    const err = on.error ? `<p class="cv-alert" role="alert">${esc(on.error)}</p>` : '';
    if (!r) {
      onlinePanel.innerHTML = `
        <div class="cv-name">
          <label class="cv-label" for="cv-name">Tên của em <span class="cv-req">(bắt buộc)</span></label>
          <input id="cv-name" class="cv-name-input" maxlength="20" autocomplete="nickname" enterkeyhint="done"
            placeholder="Ví dụ: Minh Anh 7A" value="${esc(on.nameDraft ?? myName())}">
        </div>
        ${err}
        <div class="cv-lobby">
          <form class="cv-lobby__box" data-form="join">
            <h2 class="cv-h">Vào phòng của bạn <span class="small muted">· cầm Đen</span></h2>
            <div class="cv-join">
              <input id="cv-code" class="cv-code-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"
                placeholder="Mã 4 số" value="${esc(on.prefill)}" aria-label="Mã phòng 4 số">
              <button type="submit" class="btn btn--primary">Vào phòng</button>
            </div>
          </form>
          <div class="cv-lobby__box cv-lobby__box--create">
            <h2 class="cv-h">Hoặc tạo phòng mới <span class="small muted">· cầm Trắng</span></h2>
            <button type="button" class="btn btn--ghost" data-act="create">＋ Tạo phòng</button>
          </div>
        </div>
        <p class="small muted cv-lead">Không cần đăng nhập. Gửi mã 4 số hoặc link mời cho bạn ở máy khác.</p>`;
      if (on.prefill) {
        setTimeout(() => {
          const n = onlinePanel.querySelector('#cv-name');
          (n && !n.value.trim() ? n : onlinePanel.querySelector('button[type="submit"]'))?.focus({ preventScroll: true });
        }, 50);
      }
      return;
    }
    const code = r.code;
    const codeBox = `
      <div class="cv-room">
        <div><span class="cv-label">Mã phòng</span><div class="cv-code" aria-label="Mã phòng ${code.split('').join(' ')}">${code}</div></div>
        <div class="cv-room__btns">
          <button type="button" class="btn btn--ghost btn--small" data-act="copy-code">Sao chép mã</button>
          <button type="button" class="btn btn--ghost btn--small" data-act="copy-link">Sao chép link mời</button>
        </div>
      </div>`;
    const link = on.link === 'open' ? '' : `<p class="cv-alert cv-alert--soft">${on.link === 'connecting' ? 'Đang kết nối tới phòng…' : 'Mất mạng — đang thử kết nối lại…'}</p>`;
    const note = on.note ? `<p class="cv-note">${esc(on.note)}</p>` : '';
    if (!s) { onlinePanel.innerHTML = codeBox + link + err; return; }
    const other = s.you === 'w' ? 'b' : 'w';
    let body = '';
    if (s.status === 'waiting') {
      body = `<p class="cv-wait"><span class="cv-dots" aria-hidden="true"></span> ${esc(s.names?.[s.you] || 'Em')} ơi, đang chờ bạn vào phòng…</p>
        <p class="small muted">Gửi mã <b>${code}</b> hoặc link mời cho bạn. Bạn vào là ván bắt đầu ngay.</p>
        <div class="cv-actions"><button type="button" class="btn btn--ghost btn--small btn--danger-text" data-act="leave">Huỷ phòng</button></div>`;
    } else if (s.status === 'playing') {
      const offerIn = s.drawOffer === other;
      const offerOut = s.drawOffer === s.you;
      const oppName = esc(s.names?.[other] || 'Bạn');
      body = `${s.online[other] ? '' : `<p class="cv-alert cv-alert--soft">${oppName} đang mất kết nối. Ván vẫn được giữ nguyên, chờ bạn quay lại nhé.</p>`}
        ${offerIn ? `<div class="cv-offer" role="alert"><p><b>${oppName} xin hoà.</b> Em đồng ý không?</p>
          <div class="cv-actions"><button type="button" class="btn btn--primary btn--small" data-act="draw-accept">Đồng ý hoà</button>
          <button type="button" class="btn btn--ghost btn--small" data-act="draw-decline">Đánh tiếp</button></div></div>` : ''}
        <div class="cv-actions">
          <button type="button" class="btn btn--ghost btn--small" data-act="draw-offer" ${offerOut || offerIn ? 'disabled' : ''}>${offerOut ? 'Đã xin hoà, chờ bạn…' : '½ Xin hoà'}</button>
          <button type="button" class="btn btn--ghost btn--small btn--danger-text" data-act="resign">🏳 Đầu hàng</button>
        </div>`;
    } else {
      body = `<div class="cv-actions">
          <button type="button" class="btn btn--primary btn--small" data-act="again">Tạo phòng mới</button>
          <button type="button" class="btn btn--ghost btn--small" data-act="lobby">Về sảnh</button></div>
        <p class="small muted">Phòng này tự xoá sau 10 phút.</p>`;
    }
    onlinePanel.innerHTML = codeBox + link + note + err + body;
  }

  // ------------------------------------------------------------------ hiển thị chung
  function captured(g) {
    const left = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    for (const row of g.board()) for (const p of row) if (p && p.type !== 'k') left[p.color][p.type]++;
    const lost = { w: [], b: [] };
    let mat = 0;
    for (const c of ['w', 'b']) for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const n = Math.max(0, START_COUNT[t] - left[c][t]);
      for (let i = 0; i < n; i++) lost[c].push(t);
      mat += (c === 'w' ? 1 : -1) * VALUE[t] * left[c][t];
    }
    return { lost, mat }; // mat > 0: Trắng hơn quân
  }
  function bar(el, color, label, sub, active, extra = '') {
    const g = game();
    const { lost, mat } = captured(g);
    const other = color === 'w' ? 'b' : 'w';
    const lead = color === 'w' ? mat : -mat;
    el.innerHTML = `<span class="cv-bar__dot cv-bar__dot--${color}" aria-hidden="true"></span>
      <span class="cv-bar__name"><b>${esc(label)}</b>${sub ? ` <span class="muted">${esc(sub)}</span>` : ''}${extra}</span>
      <span class="cv-bar__caps" aria-label="Đã ăn ${lost[other].length} quân">${lost[other].map((t) => `<span class="cv-p cv-p--mini cv-p--${other}${t}"></span>`).join('')}${lead > 0 ? `<span class="cv-bar__lead">+${lead}</span>` : ''}</span>`;
    el.classList.toggle('is-turn', active);
  }
  function overText(g, ctx) {
    // ctx: { me, result, reason } — result/reason do máy chủ báo (online)
    const reason = ctx.reason || (g.isCheckmate() ? 'checkmate' : g.isStalemate() ? 'stalemate' : g.isInsufficientMaterial() ? 'insufficient'
      : g.isThreefoldRepetition() ? 'repetition' : g.isDrawByFiftyMoves() ? 'fifty' : g.isDraw() ? 'fifty' : null);
    if (!reason) return null;
    const result = ctx.result || (reason === 'checkmate' ? (g.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2');
    const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
    const why = {
      checkmate: 'Chiếu hết!', resign: winner ? `${ctx.names?.[winner === 'w' ? 'b' : 'w'] || COLOR_NAME[winner === 'w' ? 'b' : 'w']} đầu hàng.` : '',
      left: 'Một bên đã rời phòng.',
      stalemate: 'Hết nước đi (hoà pat).', insufficient: 'Không đủ quân để chiếu hết.', repetition: 'Lặp lại thế cờ 3 lần.',
      fifty: 'Luật 50 nước.', agreed: 'Hai bên đồng ý hoà.',
    }[reason] || '';
    let title, mood;
    if (!winner) { title = 'Hoà cờ'; mood = 'draw'; }
    else if (ctx.me) {
      const win = winner === ctx.me;
      title = win ? '🏆 Em thắng rồi!' : ctx.vsAi ? 'Máy thắng ván này' : `${ctx.oppName || 'Bạn'} thắng ván này`;
      mood = win ? 'win' : 'lose';
    } else { title = `${COLOR_NAME[winner]} thắng`; mood = 'win'; }
    const tip = mood === 'lose' ? (ctx.vsAi ? 'Không sao, thử lại hoặc chọn mức dễ hơn nhé!' : 'Không sao, mình làm ván khác nhé!')
      : mood === 'win' ? (ctx.vsAi ? 'Giỏi quá! Thử mức khó hơn xem sao?' : 'Chúc mừng nhà vô địch!') : '';
    return { title, why, mood, tip };
  }

  function update({ animate } = {}) {
    const g = game();
    $$('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('[data-panel="pve"]').hidden = mode !== 'pve';
    onlinePanel.hidden = mode !== 'online';
    // Sảnh "Với bạn" (chưa vào phòng): ẩn bàn cờ trống để ô nhập tên + mã phòng hiện ngay đầu màn hình
    const lobby = mode === 'online' && !on.room;
    $('.cv-play').hidden = lobby;
    $('.cv-moves-card').hidden = lobby;
    $$('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === pve.side)));
    $$('[data-level]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === pve.level)));
    if (mode === 'pve') board.flipped = pve.side === 'b';

    const me = mode === 'pve' ? pve.side : on.state?.you || on.room?.color || 'w';
    const opp = me === 'w' ? 'b' : 'w';
    const turn = g.turn();
    const playing = mode === 'pve' ? !g.isGameOver() : on.state?.status === 'playing';
    if (mode === 'pve') {
      bar($('[data-bar="top"]'), opp, 'Máy', `· ${LEVEL_NAME[pve.level]}`, playing && turn === opp, pve.thinking ? ' <span class="cv-think">đang nghĩ…</span>' : '');
      bar($('[data-bar="bottom"]'), me, 'Em', `· ${COLOR_NAME[me]}`, playing && turn === me);
    } else {
      const s = on.state;
      const oppOn = s ? s.online[opp] : false;
      const oppJoined = s && s.status !== 'waiting';
      bar($('[data-bar="top"]'), opp, oppJoined ? s.names?.[opp] || 'Bạn' : 'Đang chờ bạn…', `· ${COLOR_NAME[opp]}`, playing && turn === opp,
        oppJoined ? ` <span class="cv-pres ${oppOn ? 'is-on' : ''}" title="${oppOn ? 'đang online' : 'mất kết nối'}">${oppOn ? '● online' : '● mất kết nối'}</span>` : '');
      bar($('[data-bar="bottom"]'), me, s?.names?.[me] ? `${s.names[me]} (em)` : 'Em', `· ${COLOR_NAME[me]}`, playing && turn === me);
    }

    // dòng trạng thái
    let st = '';
    const oppName = on.state?.names?.[opp] || 'Bạn';
    const over = mode === 'pve' ? overText(g, { me, vsAi: true })
      : on.state?.status === 'over' ? overText(g, { me, result: on.state.result, reason: on.state.reason, names: on.state.names, oppName }) : null;
    // Chúc mừng (pháo giấy + nhạc) chỉ khi VỪA thắng trong lúc đang xem
    const stats = over ? gameStats(g, me) : null;
    const overKey = over ? `${mode}:${g.history().length}:${over.title}` : null;
    if (mode === 'pve' || on.state) {
      if (seenOver[mode] === undefined) seenOver[mode] = overKey;
      else if (overKey !== seenOver[mode]) {
        seenOver[mode] = overKey;
        if (over?.mood === 'win') {
          if (mode === 'pve' && saveRecord(stats)) newRecordKey = overKey;
          setTimeout(celebrate, 250);
        }
      }
    }
    if (over) st = `${over.title}${/[!.?]$/.test(over.title) ? '' : '.'} ${over.why}`;
    else if (mode === 'online' && !on.room) st = 'Tạo phòng hoặc nhập mã phòng của bạn để bắt đầu.';
    else if (mode === 'online' && on.state?.status === 'waiting') st = 'Đang chờ bạn vào phòng…';
    else if (mode === 'online' && !on.state) st = 'Đang vào phòng…';
    else {
      const mine = turn === me;
      const who = mode === 'pve' ? (mine ? 'Đến lượt em' : 'Máy đang nghĩ…') : (mine ? 'Đến lượt em' : `Đến lượt ${oppName}`);
      st = `${g.inCheck() ? `Chiếu! Vua ${COLOR_NAME[turn]} đang bị chiếu. ` : ''}${who} (quân ${COLOR_NAME[turn]}).`;
    }
    statusEl.textContent = st;
    statusEl.parentElement.classList.toggle('is-check', !over && g.inCheck());
    tickClock();

    // khung báo kết thúc ván trên bàn
    if (over) {
      const btns = mode === 'pve'
        ? '<button type="button" class="btn btn--primary btn--small" data-act="new">Chơi ván mới</button><button type="button" class="btn btn--ghost btn--small" data-act="close-over">Xem lại bàn cờ</button>'
        : '<button type="button" class="btn btn--primary btn--small" data-act="again">Tạo phòng mới</button><button type="button" class="btn btn--ghost btn--small" data-act="close-over">Xem lại bàn cờ</button>';
      const hi = over.mood === 'win' ? (overKey === newRecordKey ? `🏅 Kỷ lục mới ở mức ${LEVEL_NAME[pve.level]}!` : stats.highlight) : '';
      overEl.innerHTML = `<div class="cv-over__box cv-over__box--${over.mood}" role="alert"><p class="cv-over__title">${esc(over.title)}</p>
        <p class="cv-over__why">${esc(over.why)}</p>
        <dl class="cv-stats">
          <div><dt>Thời gian</dt><dd>${fmtTime(stats.ms)}</dd></div>
          <div><dt>Nước của em</dt><dd>${stats.myMoves}</dd></div>
          <div><dt>Quân đã ăn</dt><dd>${stats.captures}</dd></div>
        </dl>
        ${hi ? `<p class="cv-stats__hi">${esc(hi)}</p>` : over.tip ? `<p class="small">${esc(over.tip)}</p>` : ''}
        <div class="cv-actions">${btns}</div></div>`;
      overEl.hidden = overEl.dataset.dismissed === `${mode}:${g.history().length}`;
    } else if (mode === 'online' && on.state?.status === 'playing' && on.state.drawOffer && on.state.drawOffer !== on.state.you) {
      // Bạn xin hoà: hiện ngay trên bàn cờ cho dễ thấy (ở điện thoại, khung bên dưới hay bị khuất)
      overEl.innerHTML = `<div class="cv-over__box cv-over__box--draw" role="alert"><p class="cv-over__title">${esc(oppName)} xin hoà ½</p>
        <p class="cv-over__why">Em có đồng ý hoà ván này không?</p><div class="cv-actions">
        <button type="button" class="btn btn--primary btn--small" data-act="draw-accept">Đồng ý hoà</button>
        <button type="button" class="btn btn--ghost btn--small" data-act="draw-decline">Đánh tiếp</button></div></div>`;
      overEl.hidden = false; overEl.dataset.dismissed = '';
    } else { overEl.hidden = true; overEl.dataset.dismissed = ''; }

    // danh sách nước đi
    const h = g.history();
    const rows = [];
    for (let i = 0; i < h.length; i += 2) rows.push(`<li><span>${esc(viSan(h[i]))}</span><span>${h[i + 1] ? esc(viSan(h[i + 1])) : ''}</span></li>`);
    const list = $('.cv-moves');
    list.innerHTML = rows.join('') || '<li class="cv-moves__empty">Chưa có nước nào.</li>';
    list.scrollTop = list.scrollHeight;

    $('[data-panel="pve"] [data-act="undo"]').disabled = mode !== 'pve' || !g.history().some((m, i) => (i % 2 === 0 ? 'w' : 'b') === pve.side);
    if (mode === 'online') renderOnlinePanel();
    board.render({ animate });
  }

  // ------------------------------------------------------------------ đồng hồ ván đấu
  const onChessTab = () => decodeURIComponent(location.hash.slice(1)).startsWith('co-vua');
  /** Thời gian ván đang xem (ms). Online: tính theo giờ máy chủ (hai bên thấy như nhau). */
  function gameMs() {
    if (mode === 'pve') return pve.elapsed;
    const s = on.state;
    if (!s?.startedAt) return 0;
    const now = s.endedAt || Date.now() + (on.clockOffset || 0);
    return now - s.startedAt;
  }
  let lastTick = performance.now();
  function tickClock() {
    const t = performance.now();
    const dt = Math.min(2000, t - lastTick);
    lastTick = t;
    // Chơi với máy: chỉ cộng giờ khi đã đi nước đầu, chưa xong ván, đang mở tab Cờ Vua và màn hình đang bật
    if (pve.game.history().length && !pve.game.isGameOver() && !document.hidden && onChessTab()) {
      pve.elapsed += dt;
      if ((pve.saveTick = (pve.saveTick || 0) + dt) > 5000) { pve.saveTick = 0; savePve(); }
    }
    const show = mode === 'pve' ? pve.game.history().length > 0 : Boolean(on.state?.startedAt);
    clockEl.hidden = !show;
    if (show) clockEl.querySelector('b').textContent = fmtTime(gameMs());
  }
  setInterval(tickClock, 1000);
  document.addEventListener('visibilitychange', () => { lastTick = performance.now(); });

  /** Thống kê ngắn khi hết ván + một dòng "điểm nhấn" vui khi thắng. */
  function gameStats(g, me) {
    const h = g.history({ verbose: true });
    const mine = h.filter((m) => m.color === me);
    const lostMine = h.filter((m) => m.color !== me && m.captured).length;
    const last = h[h.length - 1];
    let highlight = '';
    if (lostMine === 0) highlight = '🛡 Thắng mà không mất quân nào!';
    else if (mine.length <= 20) highlight = `⚡ Thắng chớp nhoáng sau ${mine.length} nước!`;
    else if (g.isCheckmate() && last?.color === me) highlight = `🎯 Chiếu hết bằng quân ${PIECE_NAME[last.piece]}.`;
    return { ms: gameMs(), myMoves: mine.length, captures: mine.filter((m) => m.captured).length, highlight };
  }
  /** Lưu kỷ lục thắng máy (ít nước nhất, bằng nước thì nhanh hơn). Trả về true nếu vừa phá kỷ lục. */
  function saveRecord(st) {
    const rec = store.get(KEY_REC) || {};
    const old = rec[pve.level];
    if (old && (old.moves < st.myMoves || (old.moves === st.myMoves && old.ms <= st.ms))) return false;
    rec[pve.level] = { moves: st.myMoves, ms: Math.round(st.ms), at: Date.now() };
    store.set(KEY_REC, rec);
    return true;
  }

  // ------------------------------------------------------------------ sự kiện
  view.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !view.contains(b)) return;
    if (b.dataset.mode && b.dataset.mode !== mode) { setMode(b.dataset.mode); return; }
    if (b.dataset.side && b.dataset.side !== pve.side) { pve.side = b.dataset.side; pveNew(); return; }
    if (b.dataset.level) { pve.level = b.dataset.level; savePve(); update(); return; }
    const act = b.dataset.act;
    if (act === 'new') pveNew();
    else if (act === 'undo') pveUndo();
    else if (act === 'create' || act === 'again') { if (act === 'again') leaveRoom(); doCreate(b); }
    else if (act === 'lobby') leaveRoom();
    else if (act === 'leave') { if (confirm('Huỷ phòng này?')) leaveRoom(); }
    else if (act === 'copy-code') copy(on.room.code, b);
    else if (act === 'copy-link') copy(inviteLink(on.room.code), b);
    else if (act === 'draw-offer') { on.conn?.send({ t: 'draw-offer' }); if (on.state) on.state.drawOffer = on.state.you; renderOnlinePanel(); }
    else if (act === 'draw-accept') on.conn?.send({ t: 'draw-accept' });
    else if (act === 'draw-decline') { on.conn?.send({ t: 'draw-decline' }); if (on.state) on.state.drawOffer = null; update(); }
    else if (act === 'resign') { if (confirm('Em chắc chắn muốn đầu hàng?')) on.conn?.send({ t: 'resign' }); }
    else if (act === 'close-over') { overEl.hidden = true; overEl.dataset.dismissed = `${mode}:${game().history().length}`; }
  });
  view.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form="join"]');
    if (!f) return;
    e.preventDefault();
    doJoin(f.querySelector('input').value, f.querySelector('button[type="submit"]'));
  });
  view.addEventListener('input', (e) => {
    if (e.target.id === 'cv-name') { on.nameDraft = e.target.value; e.target.classList.remove('is-invalid'); return; }
    if (e.target.id !== 'cv-code') return;
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    on.prefill = e.target.value;
  });

  function setMode(m) {
    mode = m;
    board.sel = null; board.hidePromo();
    history.replaceState(null, '', `#co-vua${m === 'online' ? '/ban' : ''}`);
    if (m === 'online') {
      const r = savedRoom();
      if (r && !on.room) startConn(r);
      board.flipped = (on.state?.you || on.room?.color) === 'b';
      const u = on.game.history({ verbose: true }).pop();
      board.last = u ? { from: u.from, to: u.to } : null;
    } else {
      const u = pve.game.history({ verbose: true }).pop();
      board.last = u ? { from: u.from, to: u.to } : null;
    }
    update();
    if (m === 'pve') setTimeout(aiTurn, 300);
  }

  // rời tab Cờ Vua → ngắt kết nối phòng (vào lại thì nối lại), dừng máy đang nghĩ
  window.addEventListener('hashchange', () => {
    if (decodeURIComponent(location.hash.slice(1)).startsWith('co-vua')) return;
    if (on.conn) { on.conn.close(); on.conn = null; on.room = null; on.state = null; }
    pve.job++; pve.thinking = false;
  });

  return {
    enter(parts) {
      const [p0, p1] = parts;
      if (p0 === 'vao' && /^\d{4}$/.test(p1 || '')) {
        on.prefill = p1;
        mode = 'online';
        const r = savedRoom();
        if (r && r.code === p1) { if (!on.room) startConn(r); }
        else if (on.room && on.room.code !== p1) { /* đang ở phòng khác: giữ nguyên, chỉ điền sẵn mã */ }
        history.replaceState(null, '', '#co-vua/ban');
        setMode('online');
        return;
      }
      setMode(p0 === 'ban' ? 'online' : 'pve');
    },
  };
}
