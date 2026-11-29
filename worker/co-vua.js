// Cloudflare Worker "gdtc-tro-ly": phát trang tĩnh (như trước) + phòng Cờ Vua online mã 4 số.
//
// - Mọi tệp tĩnh (index.html, js/, css/…) vẫn do Cloudflare phát thẳng từ thư mục gốc repo (cấu hình
//   "assets" trong wrangler.jsonc); mã này chỉ chạy cho đường dẫn /api/co-vua/… (không trùng tệp nào).
// - KHÔNG đụng tới việc gửi kết quả tự tập: phần đó đi thẳng tới Google Apps Script (js/result-upload.js).
//
// Mỗi phòng là một Durable Object (ChessRoom) đặt tên theo mã 4 số. Phòng giữ thế cờ + danh sách nước đi,
// kiểm luật bằng chess.js (không gian lận được) và đẩy nước đi cho hai bên qua WebSocket.
//
//   POST /api/co-vua/tao   { name }         → { code, token, color: 'w' }   tạo phòng (người tạo cầm Trắng)
//   POST /api/co-vua/vao   { code, name }   → { code, token, color: 'b' }   vào phòng (cầm Đen, ván bắt đầu)
//   GET  /api/co-vua/phong/<code>?token=…   (WebSocket)                      nhận / gửi nước đi
//
// Tin nhắn WebSocket (JSON): người chơi gửi { t: 'move', from, to, promotion?, ply } · 'draw-offer' ·
// 'draw-accept' · 'draw-decline' · 'resign' · 'leave'; phòng gửi { t: 'state', … } (xem stateFor) và { t: 'note', … }.
// Gửi chữ "ping" thì phòng trả "pong" (giữ kết nối, không đánh thức phòng).
//
// Dọn phòng tự động (báo thức của Durable Object): ván xong → xoá sau 10 phút; chờ người vào quá 1 giờ
// hoặc 2 giờ không ai đi → xoá. Mã phòng đã xoá được dùng lại.
import { DurableObject } from 'cloudflare:workers';
import { Chess } from '../vendor/chess-1.4.0.js';

const OVER_TTL = 10 * 60 * 1000;
const WAIT_TTL = 60 * 60 * 1000;
const IDLE_TTL = 2 * 60 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
});
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const validCode = (c) => /^\d{4}$/.test(String(c || ''));
/** Tên người chơi: bỏ kí tự điều khiển / thẻ HTML, tối đa 20 kí tự. */
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/co-vua/')) return env.ASSETS.fetch(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const parts = url.pathname.split('/').filter(Boolean); // ['api','co-vua', op, code?]
    const op = parts[2];
    const room = (code) => env.ROOMS.get(env.ROOMS.idFromName(`phong-${code}`));
    try {
      if (op === 'tao' && req.method === 'POST') {
        const { name } = await req.json().catch(() => ({}));
        if (!cleanName(name)) return json({ error: 'Em nhập tên trước nhé.' }, 400);
        // Thử ngẫu nhiên các mã 1000–9999 tới khi gặp phòng trống.
        for (let i = 0; i < 30; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const r = await room(code).claim(code, cleanName(name));
          if (r.ok) return json({ code, token: r.token, color: 'w' });
        }
        return json({ error: 'Đang có quá nhiều phòng, em thử lại sau ít phút nhé.' }, 503);
      }
      if (op === 'vao' && req.method === 'POST') {
        const { code, name } = await req.json().catch(() => ({}));
        if (!validCode(code)) return json({ error: 'Mã phòng gồm 4 chữ số.' }, 400);
        if (!cleanName(name)) return json({ error: 'Em nhập tên trước nhé.' }, 400);
        const r = await room(code).join(cleanName(name));
        return r.error ? json(r, 404) : json({ code, token: r.token, color: 'b' });
      }
      if (op === 'phong' && validCode(parts[3])) {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Cần WebSocket.' }, 426);
        return room(parts[3]).fetch(req);
      }
      if (op === 'suc-khoe') return json({ ok: true, rooms: Boolean(env.ROOMS) });
      return json({ error: 'Không có đường dẫn này.' }, 404);
    } catch (err) {
      console.error('co-vua', err);
      return json({ error: 'Máy chủ cờ đang bận, em thử lại nhé.' }, 500);
    }
  },
};

/** Kết quả ván theo luật (chess.js) — null nếu chưa xong. */
function judge(chess) {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty' };
  return null;
}

export class ChessRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = undefined; // undefined = chưa nạp; null = phòng trống
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async load() {
    if (this.room === undefined) this.room = (await this.ctx.storage.get('room')) || null;
    return this.room;
  }
  async save(ttl) {
    this.room.updated = Date.now();
    if (this.room.status === 'over' && !this.room.endedAt) this.room.endedAt = this.room.updated;
    await this.ctx.storage.put('room', this.room);
    await this.ctx.storage.setAlarm(Date.now() + ttl);
  }
  ttl() {
    const r = this.room;
    return r.status === 'over' ? OVER_TTL : r.status === 'waiting' ? WAIT_TTL : IDLE_TTL;
  }
  expired(r) {
    return !r || Date.now() - r.updated > (r.status === 'over' ? OVER_TTL : r.status === 'waiting' ? WAIT_TTL : IDLE_TTL);
  }
  async wipe() {
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'Phòng đã đóng'); } catch { /* đã đóng */ } }
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  /** Giữ chỗ phòng nếu đang trống (gọi khi tạo phòng). */
  async claim(code, name = 'Bạn') {
    const r = await this.load();
    if (r && !this.expired(r)) return { ok: false };
    if (r) await this.wipe();
    this.room = {
      code, w: token(), b: null, names: { w: name, b: '' }, moves: [], status: 'waiting', result: null, reason: null,
      drawOffer: null, created: Date.now(), updated: Date.now(),
    };
    await this.save(WAIT_TTL);
    return { ok: true, token: this.room.w };
  }

  /** Người thứ hai vào phòng: cầm Đen, ván bắt đầu ngay. */
  async join(name = 'Bạn') {
    const r = await this.load();
    if (!r || this.expired(r)) return { error: 'Không tìm thấy phòng này (có thể đã hết hạn). Em kiểm tra lại mã nhé.' };
    if (r.b) return { error: 'Phòng này đã đủ 2 người.' };
    r.b = token();
    r.names = { ...(r.names || { w: 'Bạn' }), b: name };
    r.status = 'playing';
    r.startedAt = Date.now(); // đồng hồ ván đấu bắt đầu khi đủ 2 người
    await this.save(IDLE_TTL);
    this.broadcast();
    return { token: r.b };
  }

  async fetch(req) {
    const r = await this.load();
    const url = new URL(req.url);
    const t = url.searchParams.get('token') || '';
    const color = r && t && t === r.w ? 'w' : r && t && t === r.b ? 'b' : null;
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, color ? [color] : ['x']);
    if (!r || this.expired(r) || !color) {
      server.send(JSON.stringify({ t: 'gone', message: r && !this.expired(r) ? 'Em không ở trong phòng này.' : 'Phòng không còn nữa (đã hết hạn hoặc đã đóng).' }));
      server.close(4001, 'Không vào được phòng');
    } else {
      server.send(JSON.stringify(this.stateFor(color)));
      this.broadcast(color); // báo bên kia: đối thủ đã kết nối
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  online() {
    const open = (tag) => this.ctx.getWebSockets(tag).some((ws) => ws.readyState === 1 && ws !== this.closing);
    return { w: open('w'), b: open('b') };
  }
  stateFor(you) {
    const r = this.room;
    return {
      t: 'state', code: r.code, you, names: r.names || { w: '', b: '' }, moves: r.moves, status: r.status, result: r.result, reason: r.reason,
      startedAt: r.startedAt || null, endedAt: r.endedAt || null, now: Date.now(),
      drawOffer: r.drawOffer, online: this.online(),
    };
  }
  broadcast(except) {
    if (!this.room) return;
    for (const c of ['w', 'b']) {
      if (c === except) continue;
      const msg = JSON.stringify(this.stateFor(c));
      for (const ws of this.ctx.getWebSockets(c)) { try { ws.send(msg); } catch { /* mất kết nối */ } }
    }
  }
  note(color, text) {
    const msg = JSON.stringify({ t: 'note', text });
    for (const ws of this.ctx.getWebSockets(color)) { try { ws.send(msg); } catch { /* mất kết nối */ } }
  }

  async webSocketMessage(ws, raw) {
    const r = await this.load();
    const color = this.ctx.getTags(ws)[0];
    if (!r || (color !== 'w' && color !== 'b')) return;
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object' || String(raw).length > 500) return;
    const other = color === 'w' ? 'b' : 'w';
    const reply = () => ws.send(JSON.stringify(this.stateFor(color)));

    if (msg.t === 'sync') return reply();
    if (r.status !== 'playing') {
      if (msg.t === 'leave') await this.leave(color);
      return reply();
    }
    if (msg.t === 'move') {
      const chess = new Chess();
      for (const u of r.moves) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (chess.turn() !== color || (msg.ply != null && msg.ply !== r.moves.length)) return reply();
      let mv;
      try { mv = chess.move({ from: String(msg.from), to: String(msg.to), promotion: msg.promotion ? String(msg.promotion) : undefined }); }
      catch { return reply(); }
      r.moves.push(mv.from + mv.to + (mv.promotion || ''));
      if (r.drawOffer) r.drawOffer = null; // đi một nước là coi như từ chối lời xin hoà
      const end = judge(chess);
      if (end) Object.assign(r, end, { status: 'over' });
    } else if (msg.t === 'draw-offer') {
      if (r.drawOffer === color) return;
      if (r.drawOffer === other) Object.assign(r, { status: 'over', result: '1/2-1/2', reason: 'agreed', drawOffer: null });
      else r.drawOffer = color;
    } else if (msg.t === 'draw-accept') {
      if (r.drawOffer !== other) return reply();
      Object.assign(r, { status: 'over', result: '1/2-1/2', reason: 'agreed', drawOffer: null });
    } else if (msg.t === 'draw-decline') {
      if (r.drawOffer !== other) return reply();
      r.drawOffer = null;
      this.note(other, `${r.names?.[color] || 'Bạn'} chưa đồng ý hoà. Mình đánh tiếp nhé!`);
    } else if (msg.t === 'resign') {
      Object.assign(r, { status: 'over', result: color === 'w' ? '0-1' : '1-0', reason: 'resign', drawOffer: null });
    } else if (msg.t === 'leave') {
      await this.leave(color);
      return;
    } else return;
    await this.save(this.ttl());
    this.broadcast();
  }

  /** Rời phòng: đang chờ thì đóng phòng luôn; đang đánh thì coi như đầu hàng. */
  async leave(color) {
    const r = this.room;
    if (r.status === 'waiting') { await this.wipe(); return; }
    if (r.status === 'playing') Object.assign(r, { status: 'over', result: color === 'w' ? '0-1' : '1-0', reason: 'left', drawOffer: null });
    await this.save(this.ttl());
    this.broadcast();
  }

  async webSocketClose(ws) {
    this.closing = ws; // socket đang đóng chưa chắc đã đổi trạng thái — loại nó khi báo ai đang online
    try { ws.close(1000, 'Đã đóng'); } catch { /* đã đóng */ }
    await this.load();
    this.broadcast();
    this.closing = null;
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }

  async alarm() {
    const r = await this.load();
    if (!r) return;
    if (this.expired(r)) { await this.wipe(); return; }
    await this.ctx.storage.setAlarm(r.updated + this.ttl() + 1000);
  }
}
