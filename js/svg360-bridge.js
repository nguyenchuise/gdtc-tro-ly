// Cầu nối cho mô hình "Vector SVG 2.5D xoay 360°" (tệp Gemini, nhúng iframe figures3d/<mã-bài>.html ở mục 2. Video).
// Dùng chung cho mọi tệp — dù được tạo từ tài khoản Gemini nào — để các bài có cùng một trải nghiệm:
//  - Chỉ giữ khung hình người mẫu, tự co giãn và căn giữa trong khung (iPhone, Android, máy tính).
//  - CAMERA THÔNG MINH THỐNG NHẤT: đọc gợi ý góc nhìn của từng nhịp (optCam / optYaw / viewRec / chữ "Tối ưu: …"),
//    gộp các nhịp gần góc nhau thành một góc ổn định, chỉ xoay khi động tác THẬT SỰ cần góc khác
//    (vd sang động tác nằm/chống đẩy cần nhìn ngang), xoay mượt và có kiểm soát — không lắc qua lắc lại mỗi nhịp.
//  - Kéo ngang trên hình để tự xoay 360° (trên điện thoại vẫn cuộn trang được bằng vuốt dọc). Đã kéo tay thì
//    giữ góc em chọn; chạm nút góc trên-trái để trở lại góc tự động.
//  - Nói chuyện với trang chính y như cầu nối mô hình 3D cũ (js/fig3d-bridge.js): báo nhịp đang hiện để ảnh SGK
//    chạy cùng nhịp; nhận lệnh chạy / dừng / chọn nhịp / tốc độ / điểm khớp AI / chờ đọc xong.
// Không sửa lõi vẽ của tệp Gemini: chỉ dùng appState, renderStage(), selectExercise() mà mọi tệp đều có.
(function () {
  'use strict';
  if (window.parent === window) return; // mở trực tiếp tệp → giữ nguyên giao diện gốc của tệp
  /* global appState, POSES, EXERCISES, renderStage, selectExercise */
  if (typeof appState === 'undefined' || typeof renderStage !== 'function') return;
  const multi = typeof EXERCISES !== 'undefined';
  let lists;
  try { lists = multi ? EXERCISES.map((e) => e.poses) : [POSES]; } catch { return; }
  const $ = (s) => document.querySelector(s);
  const send = (m) => window.parent.postMessage({ type: 'fig3d', ...m }, '*');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const norm360 = (a) => ((a % 360) + 360) % 360;
  const diff = (a, b) => ((((b - a) % 360) + 540) % 360) - 180; // góc ngắn nhất đi từ a tới b (−180…180)

  // ---------------------------------------------------------------- danh sách nhịp phẳng (giống fig3d-bridge)
  const flat = [];
  lists.forEach((L, ex) => L.forEach((p, i) => flat.push({
    ex, i, code: p.code || `Nhịp ${i + 1}`, title: p.shortTitle || '', caption: p.caption || '',
    tip: p.rearTip || p.rearNote || '', angle: p.angleRef || '',
    group: multi ? String(EXERCISES[ex].tabLabel || EXERCISES[ex].title || '').trim() : String(p.group || '').trim(),
  })));
  const flatIndex = (ex, i) => { let k = 0; for (let e = 0; e < ex; e++) k += lists[e].length; return k + i; };

  // ---------------------------------------------------------------- 1) gợi ý góc của từng nhịp
  const SIDE = 90, REAR = 180;
  function hintOf(p, ex) {
    const label = String(p.viewRecLabel || '');
    let yaw = null, pitch = null;
    if (p.optCam && Number.isFinite(+p.optCam.yaw)) { yaw = +p.optCam.yaw; pitch = +p.optCam.pitch; }
    else if (Number.isFinite(+p.optYaw)) { yaw = +p.optYaw; pitch = +p.optPitch; }
    else if (p.viewRec === 'side') yaw = SIDE;
    else if (p.viewRec === 'rear') yaw = REAR;
    else if (/NGANG\s*90/i.test(label)) yaw = SIDE;
    else if (/(SAU|CHÉO|Chéo|NGHIÊNG|Nghiêng)[^0-9]{0,24}(\d{2,3})°/.test(label)) yaw = +label.match(/(SAU|CHÉO|Chéo|NGHIÊNG|Nghiêng)[^0-9]{0,24}(\d{2,3})°/)[2];
    else {
      const e = multi ? EXERCISES[ex] : null;
      const d = e && (Number.isFinite(+e.defaultYaw) ? +e.defaultYaw : Number.isFinite(+e.defaultCamYaw) ? +e.defaultCamYaw : null);
      yaw = d ?? REAR;
    }
    yaw = norm360(yaw);
    const strong = /^\s*Bắt buộc/i.test(label);
    if (!Number.isFinite(pitch)) pitch = Math.abs(diff(yaw, REAR)) < 15 || Math.abs(diff(yaw, SIDE)) < 15 || Math.abs(diff(yaw, 270)) < 15 ? 6 : 11;
    return { yaw, pitch, strong };
  }

  // ---------------------------------------------------------------- 2) kế hoạch camera: góc ổn định theo đoạn
  // Trong mỗi động tác, gom các nhịp liên tiếp vào một đoạn khi chúng nằm trong cung ≤ 90° (mọi nhịp cách góc
  // giữa ≤ 45°) và nhịp "Bắt buộc" cách góc giữa ≤ 25°. Đoạn 1–2 nhịp không bắt buộc kẹp giữa hai đoạn cùng góc
  // thì theo luôn góc hai bên (không xoay đi rồi xoay về). Hai động tác liền nhau lệch ≤ 15° thì dùng chung góc.
  const MAX_SPAN = 90, STRONG_TOL = 25, SANDWICH_TOL = 30, JOIN_TOL = 15;
  function planCamera() {
    const segs = [];
    lists.forEach((L, ex) => {
      let cur = null;
      L.forEach((p, i) => {
        const h = hintOf(p, ex);
        if (cur) {
          const y = cur.base + diff(cur.base, h.yaw);
          const lo = Math.min(cur.lo, y), hi = Math.max(cur.hi, y), mid = (lo + hi) / 2;
          const strongs = h.strong ? [...cur.strongs, y] : cur.strongs;
          if (hi - lo <= MAX_SPAN && strongs.every((s) => Math.abs(s - mid) <= STRONG_TOL)) {
            Object.assign(cur, { lo, hi, strongs, to: flatIndex(ex, i) }); cur.pitches.push(h.pitch); return;
          }
          segs.push(cur);
        }
        cur = { ex, from: flatIndex(ex, i), to: flatIndex(ex, i), base: h.yaw, lo: h.yaw, hi: h.yaw, strongs: h.strong ? [h.yaw] : [], pitches: [h.pitch] };
      });
      if (cur) segs.push(cur);
    });
    segs.forEach((s) => {
      s.yaw = norm360((s.lo + s.hi) / 2);
      s.pitch = s.pitches.reduce((a, b) => a + b, 0) / s.pitches.length;
      s.len = s.to - s.from + 1;
    });
    // Đoạn ngắn kẹp giữa (vòng lặp: đoạn cuối nối về đoạn đầu)
    const n = segs.length;
    if (n >= 3) {
      for (let k = 0; k < n; k++) {
        const s = segs[k], a = segs[(k - 1 + n) % n], b = segs[(k + 1) % n];
        if (s.len <= 2 && !s.strongs.length && Math.abs(diff(a.yaw, b.yaw)) <= SANDWICH_TOL) { s.yaw = a.yaw; s.pitch = a.pitch; }
      }
    }
    // Động tác kế tiếp gần cùng góc → giữ nguyên góc, không xoay lắt nhắt
    for (let k = 1; k < n; k++) {
      if (Math.abs(diff(segs[k - 1].yaw, segs[k].yaw)) <= JOIN_TOL) { segs[k].yaw = segs[k - 1].yaw; segs[k].pitch = segs[k - 1].pitch; }
    }
    const plan = new Array(flat.length);
    segs.forEach((s) => { for (let k = s.from; k <= s.to; k++) plan[k] = { yaw: s.yaw, pitch: s.pitch }; });
    return plan;
  }
  const plan = planCamera();

  // ---------------------------------------------------------------- 2b) tự căn khung theo đoạn camera
  // Đo vùng bao (cả hình người + vòng sàn) của mọi nhịp ở đúng góc đã chọn, gộp theo đoạn → khung cố định
  // cho cả đoạn (không phóng to thu nhỏ theo từng động tác), phóng vừa khít và căn giữa. Kéo xoay tay → khung gốc.
  const stageEl = document.getElementById('stageSvg');
  const BASE = { x: 0, y: 0, w: 360, h: 390 };
  const MAX_ZOOM = 1.4, PAD = 0.07;
  const origRender = renderStage;
  let frameCur = { ...BASE }, frameFrom = null, frameTo = null, frameT0 = 0, frameDur = 0;
  const lerpBox = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });
  function applyFrame() {
    if (!stageEl) return;
    if (frameTo) {
      const k = frameDur ? Math.min(1, (performance.now() - frameT0) / frameDur) : 1;
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // êm hai đầu
      frameCur = lerpBox(frameFrom, frameTo, e);
      if (k >= 1) frameTo = null;
    }
    stageEl.setAttribute('viewBox', `${frameCur.x.toFixed(1)} ${frameCur.y.toFixed(1)} ${frameCur.w.toFixed(1)} ${frameCur.h.toFixed(1)}`);
  }
  window.renderStage = function () { const r = origRender.apply(this, arguments); applyFrame(); return r; };
  function frameTo_(box, dur) {
    if (!box) return;
    const same = Math.abs(box.x - frameCur.x) + Math.abs(box.y - frameCur.y) + Math.abs(box.w - frameCur.w) + Math.abs(box.h - frameCur.h) < 1;
    if (same && !frameTo) return;
    frameFrom = { ...frameCur }; frameTo = { ...box }; frameT0 = performance.now(); frameDur = reduce ? 0 : dur * 1000;
    if (!frameDur) applyFrame();
  }
  const segFrame = new Array(flat.length).fill(null);
  (function measureFrames() {
    if (!stageEl?.getBBox) return;
    const save = { ex: appState.exIdx, t: appState.t, yaw: appState.camYaw, pitch: appState.camPitch, ai: appState.showAI, pt: appState.poseTween, ct: appState.camTween };
    const boxes = [];
    try {
      Object.assign(appState, { autoOptimalCam: false, smartCam: false, followBack: false, turntable: false });
      appState.poseTween = null; appState.camTween = null;
      flat.forEach((f, k) => {
        if (multi) appState.exIdx = f.ex;
        appState.t = f.i; appState.camYaw = plan[k].yaw; appState.camPitch = plan[k].pitch;
        origRender();
        const b = stageEl.getBBox();
        boxes[k] = b && b.width > 20 && b.height > 20 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
      });
    } catch { return; } finally {
      Object.assign(appState, { exIdx: save.ex, t: save.t, camYaw: save.yaw, camPitch: save.pitch, showAI: save.ai, poseTween: save.pt, camTween: save.ct });
    }
    // gộp theo đoạn có cùng góc liên tiếp
    let s0 = 0;
    for (let k = 1; k <= flat.length; k++) {
      if (k < flat.length && plan[k].yaw === plan[s0].yaw && plan[k].pitch === plan[s0].pitch) continue;
      const bs = boxes.slice(s0, k).filter(Boolean);
      if (bs.length) {
        let x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
        let x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h));
        // Lề: hai bên 7%, trên đầu ít (6%) để hình người nằm cao, dưới chân chừa ~12% khung cho thanh điều khiển nổi
        // (‹ ▶ ›) của trang chính — nhờ vậy chân và vòng sàn không bị thanh che.
        const pw = (x1 - x0) * PAD, ch = y1 - y0;
        x0 -= pw; x1 += pw;
        const top = y0 - Math.max(10, ch * 0.06), bottom = y1 + Math.max(6, ch * 0.03);
        const BAR = 0.12;
        const ar = BASE.w / BASE.h;
        let needH = (bottom - top) / (1 - BAR), w = x1 - x0, h = needH;
        if (w / h > ar) h = w / ar; else w = h * ar;
        // giữ tỉ lệ khung gốc 360:390, không phóng quá 1,4 lần, không nhỏ hơn khung gốc
        w = Math.min(BASE.w, Math.max(BASE.w / MAX_ZOOM, w)); h = w / ar;
        const cx = (x0 + x1) / 2;
        // Khung dư chỗ (tư thế nằm ngang, khung rộng) → chia phần dư 40% trên / 60% dưới: hình người vẫn nằm cao
        // nhưng không để trống quá nhiều ở đáy
        const spare = h - needH;
        const y = spare >= 0 ? top - spare * 0.4 : (top + bottom) / 2 - h / 2 + h * BAR / 2;
        const box = { x: cx - w / 2, y, w, h };
        for (let j = s0; j < k; j++) segFrame[j] = box;
      }
      s0 = k;
    }
  })();

  // ---------------------------------------------------------------- 3) tắt các kiểu tự xoay riêng của từng tệp
  Object.assign(appState, { activeTab: 'stage', turntable: false, autoOptimalCam: false, smartCam: false, gallerySmart: false, followBack: false });
  ['chkAutoCam', 'chkSmartCam'].forEach((id) => { const c = document.getElementById(id); if (c) c.checked = false; });
  // Vòng tròn số độ/la bàn trên sàn vẫn giữ (giúp em hình dung hướng), bỏ cuộn-chuột-phóng-to để trang cuộn được
  window.addEventListener('wheel', (e) => e.stopImmediatePropagation(), { capture: true });

  // ---------------------------------------------------------------- 4) giao diện nhúng: chỉ còn khung hình
  const shell = $('.viewport-shell');
  if (shell) {
    document.body.appendChild(shell);
    const st = document.createElement('style');
    st.textContent = `
      html, body { margin: 0 !important; padding: 0 !important; height: 100% !important; overflow: hidden !important;
        background: transparent !important; overscroll-behavior: none; }
      body > *:not(.viewport-shell):not(script):not(style):not(.g360-ui) { display: none !important; }
      .viewport-shell { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; margin: 0 !important;
        padding: 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; aspect-ratio: auto !important;
        display: flex !important; align-items: center !important; justify-content: center !important;
        background: radial-gradient(circle at 50% 36%, #fff 0%, #f1f8f5 64%, #e3efe9 100%) !important; }
      #stageSvg { width: 100% !important; height: 100% !important; max-width: 100% !important; max-height: 100% !important;
        display: block !important; touch-action: pan-y !important; cursor: grab; }
      #stageSvg:active { cursor: grabbing; }
      #hudAngle, .hud-reset, .drag-hint, .hint-tag, .hud-top { display: none !important; }
      .hud-bottom { position: absolute !important; left: 6px !important; right: 6px !important; bottom: 6px !important; top: auto !important;
        display: flex !important; justify-content: space-between !important; pointer-events: none; margin: 0 !important; padding: 0 !important; }
      .hud-bottom .lr-pill { font-size: 10px !important; padding: 2px 7px !important; opacity: .85; }
      .g360-cam { position: fixed; left: 6px; top: 6px; z-index: 5; display: inline-flex; align-items: center; gap: 5px; max-width: calc(100% - 12px);
        padding: 4px 10px 4px 8px; border-radius: 999px; border: 1px solid rgba(15, 40, 28, .14); background: rgba(255, 255, 255, .9);
        font: 600 11px/1.25 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0b7350; cursor: pointer;
        box-shadow: 0 2px 6px rgba(15, 40, 28, .12); -webkit-tap-highlight-color: transparent; white-space: nowrap; }
      .g360-cam.is-manual { color: #9a3412; border-color: #fdba74; background: #fff7ed; }
      .g360-cam:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
      @media (max-height: 260px) { .g360-cam { font-size: 10px; padding: 2px 8px; } .hud-bottom { display: none !important; } }
      /* Trang chính đặt thanh điều khiển nổi (‹ ▶ ›) ở giữa đáy khung: khung hẹp thì bỏ hai nhãn TRÁI/PHẢI ở góc
         dưới (vòng sàn đã ghi TRÁI/PHẢI), khung rộng thì hai nhãn nằm hai bên thanh, không chồng nhau. */
      @media (max-width: 440px) { .hud-bottom { display: none !important; } }`;
    document.head.appendChild(st);
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  // Nút góc nhìn (trên-trái): cho biết đang xem góc nào; đã kéo tay thì chạm để về góc tự động.
  const camBtn = document.createElement('button');
  camBtn.type = 'button';
  camBtn.className = 'g360-cam g360-ui';
  document.body.appendChild(camBtn);
  // Lời gợi ý "kéo để xoay": gộp vào nút góc nhìn trong 4,5 giây đầu (không đè lên hình người mẫu)
  let hintUntil = 0;
  try {
    if (!sessionStorage.getItem('g360-hint')) { hintUntil = performance.now() + 4500; sessionStorage.setItem('g360-hint', '1'); }
  } catch { /* chế độ riêng tư */ }

  const viewName = (y) => {
    const a = norm360(y), d = (t) => Math.abs(diff(a, t));
    if (d(180) <= 12) return 'Phía sau';
    if (d(90) <= 15) return 'Ngang';
    if (d(270) <= 15) return 'Ngang (bên kia)';
    if (d(0) <= 15) return 'Chính diện';
    if (d(180) <= 75) return 'Chéo sau';
    return 'Chéo trước';
  };
  let auto = true;
  let shownKey = '';
  function updateCamBtn() {
    const y = Math.round(norm360(appState.camYaw));
    const hinting = auto && performance.now() < hintUntil;
    const key = `${auto}|${viewName(y)}|${auto ? '' : y}|${hinting}`;
    if (key === shownKey) return;
    shownKey = key;
    camBtn.classList.toggle('is-manual', !auto);
    camBtn.textContent = auto ? `🎥 ${viewName(y)} · tự động${hinting ? ' · ↔ kéo để xoay' : ''}` : `✋ ${viewName(y)} ${y}° · về tự động`;
    camBtn.setAttribute('aria-label', auto ? `Góc nhìn ${viewName(y)}, đang tự chọn góc` : 'Về góc nhìn tự động');
    camBtn.title = auto ? 'Góc nhìn tự chọn theo từng động tác. Kéo ngang trên hình để tự xoay.' : 'Chạm để trở lại góc nhìn tự động';
  }

  // ---------------------------------------------------------------- 5) camera: xoay mượt tới góc của đoạn
  let target = null;
  let opts_frame = null;
  function camTo(yaw, pitch, { instant = false, frame = null } = {}) {
    opts_frame = frame;
    const start = appState.camYaw;
    const end = start + diff(start, yaw);
    const endPitch = Number.isFinite(pitch) ? pitch : appState.camPitch;
    target = { yaw: norm360(yaw), pitch: endPitch };
    if (instant || reduce) { appState.camTween = null; appState.camYaw = norm360(yaw); appState.camPitch = endPitch; frameTo_(opts_frame, 0); renderStage(); return; }
    const amount = Math.abs(end - start);
    if (amount < 3 && Math.abs(endPitch - appState.camPitch) < 1.5) { frameTo_(frame, 0.8); return; }
    // 90° ≈ 1,1 giây: đủ chậm để không chóng mặt, đủ nhanh để kịp nhịp
    const dur = 0.55 + 0.6 * Math.min(1, amount / 90);
    appState.camTween = { startYaw: start, endYaw: end, startPitch: appState.camPitch, endPitch, t: 0, dur };
    frameTo_(frame, dur);
  }
  function followPlan(k, opts) {
    if (!auto || !plan[k]) return;
    const p = plan[k];
    if (target && Math.abs(diff(target.yaw, p.yaw)) < 3 && Math.abs(target.pitch - p.pitch) < 1.5 && !opts?.instant) return;
    camTo(p.yaw, p.pitch, { ...opts, frame: segFrame[k] || BASE });
  }
  camBtn.addEventListener('click', () => {
    if (auto) return;
    auto = true; target = null;
    followPlan(flatIdx());
    updateCamBtn();
  });
  // Xoay tay: khung rộng như bản gốc (xoay góc nào cũng không cắt hình) nhưng giữ độ cao đã nâng của đoạn
  const manualFrame = () => { const f = segFrame[flatIdx()]; return f ? { x: 0, y: f.y, w: BASE.w, h: BASE.h } : BASE; };
  // Kéo tay (ngang > 6px) → giữ góc em chọn
  const stage = $('#stageSvg');
  let down = null;
  stage?.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; }, true);
  stage?.addEventListener('pointermove', (e) => {
    if (!down || !auto) return;
    if (Math.abs(e.clientX - down.x) > 6) { auto = false; target = null; hintUntil = 0; frameTo_(manualFrame(), 0.5); updateCamBtn(); }
  }, true);
  window.addEventListener('pointerup', () => { down = null; }, true);
  window.addEventListener('pointercancel', () => { down = null; }, true);

  // ---------------------------------------------------------------- 6) nhịp, chuyển động tác, lệnh từ trang chính
  const curEx = () => (multi ? appState.exIdx || 0 : 0);
  const len = () => lists[curEx()].length || 1;
  const local = () => { const n = len(); return Math.round(((appState.t % n) + n) % n) % n; };
  const flatIdx = () => flatIndex(curEx(), local());
  const frac = () => { const n = len(); const w = ((appState.t % n) + n) % n; return w - Math.floor(w); };
  // Đang đứng đúng một tư thế (ngoài đoạn chuyển động 0,12 → 0,92 của samplePoseAtTime)
  const atPose = () => { const f = frac(); return f >= 0.92 || f <= 0.12; };

  function selectEx(e) {
    if (!multi || curEx() === e) return;
    const wasPlaying = appState.playing;
    if (typeof selectExercise === 'function') selectExercise(e);
    else { appState.exIdx = e; appState.t = 0; appState.poseTween = null; }
    appState.playing = wasPlaying;
  }
  function setPlaying(on) {
    appState.playing = Boolean(on);
    try { if (typeof syncPlayBtn === 'function') syncPlayBtn(); } catch { /* bỏ qua */ }
  }
  function goto(K) {
    const f = flat[((K % flat.length) + flat.length) % flat.length];
    selectEx(f.ex);
    appState.poseTween = { start: appState.t, end: f.i, t: 0, dur: 0.45 };
    if (auto && plan[flatIndex(f.ex, f.i)]) followPlan(flatIndex(f.ex, f.i));
  }
  function setAI(on) {
    appState.showAI = Boolean(on);
    const c = document.getElementById('chkAI');
    if (c) c.checked = appState.showAI;
    renderStage();
  }

  // Bắt đầu từ nhịp đầu (TTCB / nhịp chuẩn bị), đúng góc của nhịp đầu — bài nào cũng giống nhau
  if (multi) selectEx(0);
  appState.t = 0; appState.poseTween = null; appState.speed = 1;
  followPlan(0, { instant: true });
  updateCamBtn();

  let last = -1, lastLocal = -1, speaking = false, switching = false;
  function loop() {
    try {
      // Trang chính đang đọc nhịp: chạy nốt tới đúng tư thế rồi mới dừng (không khựng giữa đường)
      if (speaking && appState.playing && atPose()) setPlaying(false);
      // Bài nhiều động tác: hết động tác này (đang đứng ở tư thế cuối) → sang động tác kế tiếp
      if (multi && appState.playing && !appState.poseTween) {
        const n = len(), w = ((appState.t % n) + n) % n;
        if (!switching && w >= n - 1 + 0.10 && w < n - 1 + 0.5) {
          switching = true;
          selectEx((curEx() + 1) % lists.length);
          setPlaying(true);
        } else if (w < n - 1) switching = false;
        lastLocal = local();
      }
      const k = flatIdx();
      if (k !== last) {
        last = k;
        send({ ev: 'beat', k, playing: Boolean(appState.playing) });
        followPlan(k);
      }
      if (frameTo && !appState.camTween && !appState.playing) renderStage();
      updateCamBtn();
    } catch { /* bỏ qua */ }
    requestAnimationFrame(loop);
  }

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || m.type !== 'fig3d' || !m.cmd) return;
    if (m.cmd === 'speaking') { speaking = Boolean(m.on); return; }
    if (m.cmd === 'goto') { goto(m.k); last = -1; }
    else if (m.cmd === 'play') setPlaying(true);
    else if (m.cmd === 'pause') setPlaying(false);
    else if (m.cmd === 'ai') { if (Boolean(appState.showAI) !== Boolean(m.on)) setAI(m.on); }
    else if (m.cmd === 'speed') appState.speed = Number(m.v) || 1;
    else if (m.cmd === 'autocam') { auto = true; target = null; followPlan(flatIdx()); updateCamBtn(); }
    else if (m.cmd === 'resize') { window.dispatchEvent(new Event('resize')); renderStage(); }
  });

  window.__g360 = { plan, flat, segFrame, get auto() { return auto; }, get frame() { return frameCur; } }; // để kiểm tra
  send({ ev: 'ready', n: flat.length, poses: flat, kind: 'svg360' });
  requestAnimationFrame(loop);
})();
