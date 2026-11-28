// Bàn cờ cho tab Cờ Vua: chạm để chọn quân, chạm ô để đi (chạy mượt cả trong Zalo — không dùng kéo-thả).
// Hiện chấm gợi ý các ô đi được, tô nước vừa đi, ô Vua đỏ khi bị chiếu, bảng chọn quân khi phong cấp,
// xoay bàn theo phe của em. Luật cờ do chess.js lo (truyền vào qua `game`).

const FILES = 'abcdefgh';
const NAME = { p: 'Tốt', n: 'Mã', b: 'Tượng', r: 'Xe', q: 'Hậu', k: 'Vua' };
const SIDE = { w: 'trắng', b: 'đen' };

export class Board {
  /**
   * @param {HTMLElement} el  khung chứa
   * @param {object} opt
   *   game():        trả về đối tượng Chess hiện tại
   *   canMove(color): em có được đi quân màu này lúc này không
   *   onMove({from,to,promotion}): khi em đi một nước hợp lệ
   */
  constructor(el, { game, canMove, onMove }) {
    this.el = el;
    this.game = game;
    this.canMove = canMove;
    this.onMove = onMove;
    this.flipped = false;
    this.sel = null;
    this.last = null;
    this.el.classList.add('cv-board');
    this.el.setAttribute('role', 'grid');
    this.el.setAttribute('aria-label', 'Bàn cờ');
    this.squares = new Map();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cv-sq';
        b.innerHTML = '<span class="cv-p"></span><span class="cv-co cv-co--r"></span><span class="cv-co cv-co--f"></span>';
        this.el.append(b);
      }
    }
    this.cells = [...this.el.children];
    this.promo = document.createElement('div');
    this.promo.className = 'cv-promo';
    this.promo.hidden = true;
    this.el.after(this.promo);
    // touchend/click đều đến đây; dùng click là đủ (Zalo/iOS đều phát click sau chạm).
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('.cv-sq');
      if (b) this.tap(b.dataset.sq);
    });
  }

  setFlipped(on) { this.flipped = Boolean(on); this.render(); }

  /** Vẽ lại toàn bộ bàn. animate: { from, to } để quân trượt từ ô cũ sang ô mới. */
  render({ animate } = {}) {
    const g = this.game();
    const board = g.board(); // [hàng 8 … hàng 1][a … h]
    const check = g.inCheck() ? this.kingSquare(g, g.turn()) : null;
    const targets = this.sel ? new Map(g.moves({ square: this.sel, verbose: true }).map((m) => [m.to, m])) : new Map();
    this.cells.forEach((b, k) => {
      const vr = Math.floor(k / 8), vf = k % 8;
      const r = this.flipped ? 7 - vr : vr, f = this.flipped ? 7 - vf : vf;
      const sq = FILES[f] + (8 - r);
      const p = board[r][f];
      b.dataset.sq = sq;
      b.className = `cv-sq ${(r + f) % 2 ? 'cv-sq--dark' : 'cv-sq--light'}`;
      if (this.last && (this.last.from === sq || this.last.to === sq)) b.classList.add('is-last');
      if (sq === this.sel) b.classList.add('is-sel');
      if (sq === check) b.classList.add('is-check');
      const t = targets.get(sq);
      if (t) b.classList.add(p || t.flags.includes('e') ? 'is-capture' : 'is-target');
      const piece = b.firstElementChild;
      piece.className = p ? `cv-p cv-p--${p.color}${p.type}` : 'cv-p';
      piece.style.transform = '';
      piece.style.transition = '';
      // nhãn toạ độ ở mép bàn
      b.children[1].textContent = vf === 0 ? String(8 - r) : '';
      b.children[2].textContent = vr === 7 ? FILES[f] : '';
      b.setAttribute('aria-label', `${sq}${p ? `, ${NAME[p.type]} ${SIDE[p.color]}` : ''}${t ? ', đi được' : ''}`);
      b.setAttribute('aria-pressed', sq === this.sel ? 'true' : 'false');
    });
    if (animate) this.slide(animate.from, animate.to);
  }

  /** Hiệu ứng trượt quân (chỉ đổi transform — nhẹ, không giật). */
  slide(from, to) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const cell = this.cells.find((c) => c.dataset.sq === to);
    if (!cell) return;
    const piece = cell.firstElementChild;
    const dx = (FILES.indexOf(from[0]) - FILES.indexOf(to[0])) * (this.flipped ? -1 : 1);
    const dy = (Number(to[1]) - Number(from[1])) * (this.flipped ? -1 : 1);
    piece.style.transition = 'none';
    piece.style.transform = `translate(${dx * 100}%, ${dy * 100}%)`;
    cell.classList.add('is-moving');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      piece.style.transition = 'transform 180ms ease-out';
      piece.style.transform = '';
      setTimeout(() => cell.classList.remove('is-moving'), 200);
    }));
  }

  kingSquare(g, color) {
    const b = g.board();
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = b[r][f];
      if (p && p.type === 'k' && p.color === color) return FILES[f] + (8 - r);
    }
    return null;
  }

  clearSelection() { this.sel = null; this.hidePromo(); this.render(); }

  tap(sq) {
    const g = this.game();
    if (!this.promo.hidden) { this.hidePromo(); return; }
    const p = g.get(sq);
    const mine = p && p.color === g.turn() && this.canMove(p.color);
    if (this.sel && sq !== this.sel) {
      const moves = g.moves({ square: this.sel, verbose: true }).filter((m) => m.to === sq);
      if (moves.length) {
        if (moves.some((m) => m.promotion)) { this.askPromotion(this.sel, sq, g.turn()); return; }
        const from = this.sel;
        this.sel = null;
        this.onMove({ from, to: sq });
        return;
      }
    }
    if (mine && sq !== this.sel) {
      this.sel = sq;
      navigator.vibrate?.(8);
    } else this.sel = null;
    this.render();
  }

  askPromotion(from, to, color) {
    const box = this.promo;
    box.innerHTML = `<p class="cv-promo__title">Phong cấp thành quân nào?</p><div class="cv-promo__row">${['q', 'r', 'b', 'n']
      .map((t) => `<button type="button" class="cv-promo__btn" data-t="${t}" aria-label="${NAME[t]}"><span class="cv-p cv-p--${color}${t}"></span><span>${NAME[t]}</span></button>`)
      .join('')}</div><button type="button" class="btn btn--ghost btn--small cv-promo__cancel">Huỷ</button>`;
    box.hidden = false;
    box.onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (b) { this.hidePromo(); this.sel = null; this.onMove({ from, to, promotion: b.dataset.t }); return; }
      if (e.target.closest('.cv-promo__cancel')) { this.hidePromo(); this.sel = null; this.render(); }
    };
    box.querySelector('[data-t="q"]').focus({ preventScroll: true });
  }
  hidePromo() { this.promo.hidden = true; this.promo.innerHTML = ''; }
}
