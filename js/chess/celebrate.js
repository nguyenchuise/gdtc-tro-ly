// Hiệu ứng chúc mừng khi em thắng ván cờ: pháo giấy rơi khắp màn hình + đoạn nhạc "ta-da" ngắn + rung nhẹ.
// Nhẹ (một canvas, ~2,8 giây rồi tự gỡ), không chặn bấm; máy bật "giảm chuyển động" thì bỏ pháo giấy.

const COLORS = ['#0f8a5f', '#b7f36b', '#f59e0b', '#ef4444', '#3b82f6', '#a855f7', '#fde047', '#ffffff'];
let actx = null;

/** Gọi trong một cú chạm (vd lúc em đi quân) để trình duyệt cho phát âm thanh về sau. */
export function primeAudio() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch { actx = null; }
}

function fanfare() {
  if (!actx) return;
  try {
    const t = actx.currentTime + 0.02;
    // Đô – Mi – Son – Đô cao (giữ lâu)
    [[523.25, 0, 0.13], [659.25, 0.13, 0.13], [783.99, 0.26, 0.13], [1046.5, 0.39, 0.5]].forEach(([f, at, len]) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.28, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(g).connect(actx.destination);
      o.start(t + at); o.stop(t + at + len + 0.05);
    });
  } catch { /* bỏ qua */ }
}

export function celebrate() {
  fanfare();
  navigator.vibrate?.([80, 60, 80, 60, 160]);
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'cv-confetti';
  c.setAttribute('aria-hidden', 'true');
  document.body.append(c);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  c.width = W * dpr; c.height = H * dpr;
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const N = Math.min(180, Math.round(W * H / 3500));
  const parts = Array.from({ length: N }, (_, i) => {
    const fromLeft = i % 2 === 0;
    return {
      x: fromLeft ? -10 : W + 10, y: H * (0.55 + Math.random() * 0.25),
      vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 7), vy: -(9 + Math.random() * 9),
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      color: COLORS[i % COLORS.length], round: Math.random() < 0.25,
    };
  });
  const t0 = performance.now();
  const step = (now) => {
    const t = now - t0;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.99; p.vy *= 0.99;
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (2800 - t) / 600));
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.color;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 2);
      ctx.restore();
    }
    if (t < 2800) requestAnimationFrame(step); else c.remove();
  };
  requestAnimationFrame(step);
}
