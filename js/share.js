// Nút "Chia sẻ app": mở hộp hiện trang giới thiệu có mã QR (media/gioi-thieu/), kèm nút chia sẻ qua
// Zalo / Facebook… (bảng chia sẻ của điện thoại), sao chép link, tải ảnh QR, tải PDF.
// Gắn bằng thuộc tính data-share trên bất kỳ nút nào (trang chủ, tab Cờ Vua…).

export const APP_URL = 'https://gdtc-tro-ly.nguyenthuyquyanh.workers.dev/';
const POSTER = 'media/gioi-thieu/gdtc-tro-ly-gioi-thieu.webp';
const POSTER_PNG = 'media/gioi-thieu/gdtc-tro-ly-gioi-thieu.png';
const POSTER_PDF = 'media/gioi-thieu/gdtc-tro-ly-gioi-thieu.pdf';
const TEXT = 'GDTC Trợ lý tập luyện — xem bạn mẫu, tự chấm tư thế bằng camera, chơi cờ vua. Miễn phí, không cần đăng nhập.';

let modal = null;
let lastFocus = null;

export function initShare() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-share]');
    if (!b) return;
    e.preventDefault();
    openShare();
  });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

function flash(btn, text) {
  const old = btn.innerHTML;
  btn.textContent = text;
  setTimeout(() => { btn.innerHTML = old; }, 1600);
}

function build() {
  modal = document.createElement('div');
  modal.className = 'share-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="share-modal__box" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <div class="share-modal__head">
        <h2 id="share-title">Chia sẻ app</h2>
        <button type="button" class="share-modal__x" data-close aria-label="Đóng">✕</button>
      </div>
      <div class="share-modal__poster">
        <img src="${POSTER}" width="720" height="1280" alt="Trang giới thiệu GDTC Trợ lý tập luyện có mã QR để mở trang" decoding="async">
      </div>
      <p class="share-modal__url"><span>${APP_URL.replace(/^https:\/\//, '').replace(/\/$/, '')}</span></p>
      <div class="share-modal__actions">
        <button type="button" class="btn btn--primary btn--small" data-do="native" hidden>Chia sẻ qua Zalo, Messenger…</button>
        <button type="button" class="btn btn--ghost btn--small" data-do="copy">Sao chép link</button>
        <a class="btn btn--ghost btn--small" href="${POSTER_PNG}" download="gdtc-tro-ly-ma-qr.png">Tải ảnh QR</a>
        <a class="btn btn--ghost btn--small" href="${POSTER_PDF}" download target="_blank" rel="noopener">Tải PDF</a>
      </div>
      <p class="share-modal__tip small muted">Bạn bè quét mã bằng <b>Camera</b> của điện thoại để mở trang (mở bằng trình duyệt mới nghe được giọng đọc).</p>
    </div>`;
  document.body.append(modal);
  const native = modal.querySelector('[data-do="native"]');
  native.hidden = !navigator.share;
  modal.addEventListener('click', async (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) { closeShare(); return; }
    const b = e.target.closest('[data-do]');
    if (!b) return;
    if (b.dataset.do === 'copy') flash(b, (await copyText(APP_URL)) ? '✓ Đã sao chép link' : 'Không sao chép được');
    if (b.dataset.do === 'native') {
      try {
        // Gửi kèm ảnh QR nếu điện thoại cho phép (Zalo / Messenger nhận ảnh + link)
        let files;
        try {
          const blob = await (await fetch(POSTER_PNG)).blob();
          const f = new File([blob], 'gdtc-tro-ly-ma-qr.png', { type: 'image/png' });
          if (navigator.canShare?.({ files: [f] })) files = [f];
        } catch { files = undefined; }
        await navigator.share({ title: 'GDTC Trợ lý tập luyện', text: TEXT, url: APP_URL, ...(files ? { files } : {}) });
      } catch (err) {
        if (err?.name !== 'AbortError') flash(b, (await copyText(APP_URL)) ? '✓ Đã sao chép link' : 'Không chia sẻ được');
      }
    }
  });
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeShare();
    if (e.key === 'Tab') {
      const f = [...modal.querySelectorAll('button:not([hidden]), a[href]')];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
}

export function openShare() {
  if (!modal) build();
  lastFocus = document.activeElement;
  modal.hidden = false;
  document.body.classList.add('no-scroll');
  modal.querySelector('[data-close]').focus({ preventScroll: true });
}

export function closeShare() {
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('no-scroll');
  lastFocus?.focus?.({ preventScroll: true });
}
