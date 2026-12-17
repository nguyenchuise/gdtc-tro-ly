// Hình mẫu chuyển động ghép từ chính các hình "Nhịp 1, 2, 3…" trong SGK.
// Ảnh trang sách vẫn lấy trực tiếp từ máy chủ NXB Giáo dục (không sao chép về kho mã):
// mỗi khung chỉ là một "ô cửa sổ" CSS nhìn vào đúng vùng hình trên trang.
import { esc } from './util.js';

const SPEEDS = [{ id: 'cham', label: 'Chậm', ms: 1700 }, { id: 'vua', label: 'Vừa', ms: 1100 }, { id: 'nhanh', label: 'Nhanh', ms: 650 }];
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Bài có hình động từ sách không. */
export const hasBookAnim = (ex) => Boolean(ex?.bookAnim?.frames?.length && ex.book?.pages?.length);

/** Kiểm tra trước các trang ảnh cần dùng; reject nếu có trang không tải được (mạng trường chặn…) hoặc quá lâu.
 *  Trước đây chỉ chờ onload/onerror: máy chủ NXB treo kết nối thì "Đang tải hình trong sách…" hiện mãi.
 *  Nay mỗi trang có hạn chờ; quá hạn thì báo lỗi để hiện nút Thử lại. */
const pageCheck = new Map();
const LOAD_TIMEOUT = 25000;
function loadPage(u, ms) {
  if (!u) return Promise.reject(new Error('Thiếu ảnh trang sách'));
  if (!pageCheck.has(u)) {
    pageCheck.set(u, new Promise((ok, fail) => {
      const im = new Image();
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true; clearTimeout(timer); im.onload = im.onerror = null;
        if (err) { pageCheck.delete(u); fail(err); } else ok(u);
      };
      const timer = setTimeout(() => { done(new Error(`Quá thời gian: ${u}`)); im.src = ''; }, ms);
      im.referrerPolicy = 'no-referrer';
      im.decoding = 'async';
      try { im.fetchPriority = 'high'; } catch { /* trình duyệt cũ */ }
      im.onload = () => done(); im.onerror = () => done(new Error(u));
      im.src = u;
    }));
  }
  return pageCheck.get(u);
}
export function preloadBookAnim(ex, { timeout = LOAD_TIMEOUT, onProgress } = {}) {
  const urls = [...new Set(ex.bookAnim.frames.map((f) => imageOf(ex, f.page)))];
  let n = 0;
  onProgress?.(0, urls.length);
  return Promise.all(urls.map((u) => loadPage(u, timeout).then((r) => { onProgress?.(++n, urls.length); return r; })));
}

/**
 * Gắn hình động SGK vào ô `slot`: hiện trạng thái tải (số trang, báo mạng chậm), hết hạn chờ thì báo lỗi kèm nút Thử lại.
 * create(): tạo trình chiếu khi đủ ảnh. isAlive(): trình phát còn hiển thị không.
 */
export function mountBookAnim(slot, ex, { create, isAlive = () => true }) {
  const sach = `#bai/${encodeURIComponent(ex.id)}/sach`;
  const run = () => {
    slot.innerHTML = `<div class="vfig__bookwait bookwait" role="status"><span class="bookwait__spin" aria-hidden="true"></span>
      <p class="muted small">Đang tải hình trong sách<span data-prog></span>…</p><p class="muted small" data-slow hidden>Mạng chậm, vẫn đang tải từ máy chủ NXB…</p></div>`;
    const prog = slot.querySelector('[data-prog]');
    const slow = setTimeout(() => { const s = slot.querySelector('[data-slow]'); if (s) s.hidden = false; }, 6000);
    preloadBookAnim(ex, { onProgress: (k, n) => { if (n > 1 && prog?.isConnected) prog.textContent = ` (${k}/${n} trang)`; } })
      .then(() => { clearTimeout(slow); if (isAlive()) create(); })
      .catch(() => {
        clearTimeout(slow);
        if (!isAlive()) return;
        slot.innerHTML = `<div class="vfig__bookwait bookwait bookwait--fail" role="alert"><p class="muted small">Chưa tải được ảnh sách từ máy chủ NXB (mạng chậm hoặc bị chặn).</p>
          <p class="bookwait__act"><button type="button" class="btn btn--ghost btn--small" data-retry>↻ Thử lại</button><a href="${sach}">Xem ở mục 1. Sách</a></p></div>`;
        slot.querySelector('[data-retry]').addEventListener('click', run);
      });
  };
  run();
}

function imageOf(ex, page) {
  return ex.book.pages.find((p) => p.page === page)?.image;
}

/** Ô nền hiển thị đúng vùng box [x, y, w, h] (tỉ lệ 0–1 của trang). */
function cropStyle(url, [x, y, w, h]) {
  const px = w >= 1 ? 0 : (x / (1 - w)) * 100;
  const py = h >= 1 ? 0 : (y / (1 - h)) * 100;
  return `background-image:url('${String(url).replace(/['"()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}');background-size:${(100 / w).toFixed(3)}% ${(100 / h).toFixed(3)}%;background-position:${px.toFixed(3)}% ${py.toFixed(3)}%`;
}

/**
 * Tạo trình chiếu.
 * opts.mode: 'full' (có nút, chú thích sách) | 'inset' (nhỏ gọn, trong khung camera)
 * opts.practice: true → mặc định chạy nhóm động tác máy chấm, đánh dấu nhịp được chấm.
 */
export function createBookAnim(ex, { mode = 'full', practice = false, controlled = false } = {}) {
  const A = ex.bookAnim;
  const [PW, PH] = A.pageSize || [1094, 1536];
  const focus = A.focus || {};
  const groups = [...new Set(A.frames.map((f) => f.group).filter(Boolean))];
  const isFocus = (f) => Boolean(focus.label) && f.label === focus.label && (f.group || '') === (focus.group || '');
  let group = practice && focus.group ? focus.group : null;
  // controlled: không tự chạy, không nút; trang Tự tập gọi go(k) để hiện đúng nhịp đang chấm.
  let speed = 1, i = 0, timer = 0, playing = !controlled && !reduceMotion(), alive = true;
  const list = () => A.frames.filter((f) => !group || f.group === group);

  const el = document.createElement('div');
  el.className = `bookanim bookanim--${mode}`;
  const full = mode === 'full' && !controlled;
  const withCap = mode === 'full';
  el.innerHTML = `
    ${full && groups.length > 1 ? `<div class="bookanim__groups" role="group" aria-label="Chọn động tác">
      <button type="button" class="chip chip--sm" data-g="" aria-pressed="false">Tất cả</button>
      ${groups.map((g) => `<button type="button" class="chip chip--sm" data-g="${esc(g)}" aria-pressed="false">${esc(g)}</button>`).join('')}</div>` : ''}
    <div class="bookanim__stage" role="img" aria-roledescription="hình động"></div>
    <div class="bookanim__bar">
      <p class="bookanim__label" aria-live="polite"></p>
      ${full ? `<div class="bookanim__ctrl">
        <button type="button" class="btn btn--ghost btn--small btn--icon" data-a="prev" aria-label="Nhịp trước">‹</button>
        <button type="button" class="btn btn--ghost btn--small btn--icon" data-a="play" aria-label="Dừng"></button>
        <button type="button" class="btn btn--ghost btn--small btn--icon" data-a="next" aria-label="Nhịp sau">›</button>
        <button type="button" class="btn btn--ghost btn--small" data-a="speed" aria-label="Đổi tốc độ"></button>
      </div>` : ''}
    </div>
    ${withCap ? '<div class="bookanim__cap"></div>' : ''}`;
  const stage = el.querySelector('.bookanim__stage');

  function build() {
    const L = list();
    const gKey = (f) => f.group || '';
    const multi = new Set(L.map(gKey)).size > 1;
    const dims = (F) => [Math.max(...F.map((f) => f.box[2] * PW)), Math.max(...F.map((f) => f.box[3] * PH))];
    const [maxW, maxH] = dims(L);
    // Khung sân khấu: một hình → theo hình đó; nhiều hình trong sách → theo tỉ lệ khung phổ biến (trung vị).
    const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
    const ar = Math.min(1.7, Math.max(0.55, multi ? med(L.map((f) => (f.box[2] * PW) / (f.box[3] * PH))) * 1.15 : maxW / maxH));
    stage.style.setProperty('--ar', ar.toFixed(3));
    // Cùng tỉ lệ thu phóng cho mọi khung của CÙNG MỘT HÌNH trong sách, chân đặt cùng một mặt sàn → nhìn như một người
    // đang chuyển động. Hình khác (cận cảnh, toàn cảnh) có tỉ lệ riêng để luôn vừa khung.
    // kích thước sân khấu theo điểm ảnh trang (chừa 6% lề trên để hình cao nhất không chạm viền)
    const unit = new Map();
    for (const g of new Set(L.map(gKey))) {
      const [gw, gh] = multi ? dims(L.filter((f) => gKey(f) === g)) : [maxW, maxH];
      const uW = Math.max(gw, gh * ar) / 0.94;
      unit.set(g, [uW, uW / ar]);
    }
    stage.replaceChildren(...L.map((f) => {
      const [unitW, unitH] = unit.get(gKey(f));
      const d = document.createElement('div');
      d.className = 'bookanim__frame';
      d.style.cssText = `${cropStyle(imageOf(ex, f.page), f.box)};width:${((f.box[2] * PW) / unitW) * 100}%;height:${((f.box[3] * PH) / unitH) * 100}%`;
      if (practice && isFocus(f)) d.insertAdjacentHTML('beforeend', '<span class="bookanim__badge">Máy chấm nhịp này</span>');
      return d;
    }));
    if (i >= L.length) i = 0;
    el.querySelectorAll('[data-g]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.g || null) === group)));
    show();
  }

  function show() {
    const L = list();
    const f = L[i];
    [...stage.children].forEach((c, k) => c.classList.toggle('is-on', k === i));
    const name = `${f.group ? `${f.group} · ` : ''}${f.label}`;
    const showGroup = f.group && !f.label.startsWith(f.group) && (withCap || !group);
    el.querySelector('.bookanim__label').innerHTML = `<strong>${esc(f.label)}</strong>${showGroup ? `<span>${esc(f.group)}</span>` : ''}${full ? `<em>${i + 1}/${L.length}</em>` : ''}`;
    stage.setAttribute('aria-label', `Hình trong sách: ${name}`);
    el.classList.toggle('is-focus', practice && isFocus(f));
    if (withCap) {
      const cap = el.querySelector('.bookanim__cap');
      if (f.cap) {
        const w = f.cap[2] * PW, h = f.cap[3] * PH;
        cap.innerHTML = `<div class="bookanim__capimg" role="img" aria-label="Chú thích trong sách: ${esc(f.label)}" style="${cropStyle(imageOf(ex, f.page), f.cap)};width:min(100%, ${Math.round(w * 1.05)}px);aspect-ratio:${(w / h).toFixed(3)}"></div>`;
      } else cap.innerHTML = '';
    }
    if (full) {
      const play = el.querySelector('[data-a="play"]');
      play.textContent = playing ? '❚❚' : '▶';
      play.setAttribute('aria-label', playing ? 'Dừng' : 'Chạy');
      el.querySelector('[data-a="speed"]').textContent = SPEEDS[speed].label;
    }
  }

  function tick() {
    clearTimeout(timer);
    if (!alive || !playing) return;
    const f = list()[i];
    const ms = SPEEDS[speed].ms * (practice && isFocus(f) ? 2.2 : 1);
    timer = setTimeout(() => { i = (i + 1) % list().length; show(); tick(); }, ms);
  }

  el.addEventListener('click', (ev) => {
    const g = ev.target.closest('[data-g]');
    if (g) { group = g.dataset.g || null; i = 0; build(); tick(); return; }
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    const n = list().length;
    if (a === 'prev') { i = (i - 1 + n) % n; playing = false; }
    else if (a === 'next') { i = (i + 1) % n; playing = false; }
    else if (a === 'play') playing = !playing;
    else if (a === 'speed') speed = (speed + 1) % SPEEDS.length;
    show(); tick();
  });

  build();
  tick();
  return { el, stop: () => { alive = false; clearTimeout(timer); }, go: (k) => { i = Math.max(0, Math.min(A.frames.length - 1, k)); show(); } };
}
