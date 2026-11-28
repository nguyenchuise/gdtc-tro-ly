// Kết nối phòng Cờ Vua online (mã 4 số) tới Cloudflare Worker gdtc-tro-ly (Durable Object, xem worker/co-vua.js).
// Không cần đăng nhập: khi tạo / vào phòng, máy chủ cấp một "vé" ngẫu nhiên lưu trong trình duyệt —
// tải lại trang vẫn vào lại đúng phòng, đúng phe.

const WORKER = 'https://gdtc-tro-ly.nguyenthuyquyanh.workers.dev';
const KEY = 'gdtc-co-vua-phong';

/** Địa chỉ máy chủ cờ: chạy trên chính Worker (hoặc máy thử) thì dùng cùng địa chỉ; trên GitHub Pages thì gọi sang Worker. */
export function apiBase() {
  try { const o = localStorage.getItem('gdtc-co-vua-api'); if (o) return o.replace(/\/$/, ''); } catch { /* bỏ qua */ }
  const h = location.hostname;
  if (h.endsWith('.workers.dev') || ((h === 'localhost' || h === '127.0.0.1') && location.port === '8787')) return location.origin;
  return WORKER;
}

export const savedRoom = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const saveRoom = (r) => { try { if (r) localStorage.setItem(KEY, JSON.stringify(r)); else localStorage.removeItem(KEY); } catch { /* bỏ qua */ } };
export const forgetRoom = () => saveRoom(null);

async function post(path, body) {
  let res;
  try {
    res = await fetch(`${apiBase()}/api/co-vua/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ cờ. Em kiểm tra mạng rồi thử lại nhé.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || 'Máy chủ cờ đang bận, em thử lại nhé.');
  return data;
}

export async function createRoom(name) {
  const r = await post('tao', { name });
  saveRoom(r);
  return r;
}
export async function joinRoom(code, name) {
  const mine = savedRoom();
  if (mine && mine.code === code) return mine; // phòng của chính em → vào lại
  const r = await post('vao', { code, name });
  saveRoom(r);
  return r;
}

/**
 * Mở kết nối tới phòng, tự nối lại khi rớt mạng.
 * handlers: onState(state) · onNote(text) · onGone(message) · onStatus('connecting'|'open'|'offline')
 */
export function connect(room, { onState, onNote, onGone, onStatus }) {
  let ws = null, closed = false, tries = 0, ping = 0, retry = 0;
  const url = `${apiBase().replace(/^http/, 'ws')}/api/co-vua/phong/${room.code}?token=${encodeURIComponent(room.token)}`;
  const open = () => {
    if (closed) return;
    onStatus?.('connecting');
    try { ws = new WebSocket(url); } catch { schedule(); return; }
    ws.onopen = () => {
      tries = 0;
      onStatus?.('open');
      clearInterval(ping);
      ping = setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); }, 25000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'state') onState?.(m);
      else if (m.t === 'note') onNote?.(m.text);
      else if (m.t === 'gone') { closed = true; forgetRoom(); onGone?.(m.message); }
    };
    ws.onclose = () => { clearInterval(ping); if (!closed) { onStatus?.('offline'); schedule(); } };
    ws.onerror = () => { try { ws.close(); } catch { /* bỏ qua */ } };
  };
  const schedule = () => { clearTimeout(retry); retry = setTimeout(open, Math.min(8000, 800 * 2 ** tries++)); };
  // quay lại tab / có mạng lại → nối ngay
  const wake = () => { if (!closed && (!ws || ws.readyState > 1)) { tries = 0; clearTimeout(retry); open(); } };
  const onVis = () => { if (!document.hidden) wake(); };
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', onVis);
  open();
  return {
    send(msg) { if (ws?.readyState === 1) { ws.send(JSON.stringify(msg)); return true; } return false; },
    close() {
      closed = true; clearInterval(ping); clearTimeout(retry);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', onVis);
      try { ws?.close(1000); } catch { /* bỏ qua */ }
    },
  };
}
