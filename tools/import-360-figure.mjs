// Nhập tệp "Vector SVG 2.5D xoay 360°" (Gemini) vào mục 2. Video của một bài.
//
//   node tools/import-360-figure.mjs <tệp.html> [mã-bài]
//   node tools/import-360-figure.mjs tools/nhip3d-moi/*.html        (tự ghép mã bài theo tên tệp)
//
// Với mỗi tệp:
//  1. Lưu bản gốc vào tools/gemini-src/<mã-bài>.360.html (không sửa).
//  2. Tạo figures3d/<mã-bài>.html = bản gốc + <script src="../js/svg360-bridge.js"> (cầu nối chung: khung hình
//     tự co giãn, camera thông minh thống nhất, kéo xoay 360°, báo nhịp cho ảnh SGK chạy cùng).
//  3. Bật "figure3d": true cho bài trong data/exercises.json.
//
// Tự ghép mã bài theo tên tệp: "lop_6 … nhip_1_11" → bài lớp 6 có "từ nhịp 1 đến nhịp 11";
// lớp 8, 9: "bai_1"/"phan_1" → phần 1, "bai_2"/"phan_2" → phần 2. Không chắc thì báo lỗi, ghi mã bài bằng tay.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { basename } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const fail = (m) => { console.error(`❌ ${m}`); process.exit(1); };
const args = process.argv.slice(2);
if (!args.length) fail('Cách dùng: node tools/import-360-figure.mjs <tệp.html> [mã-bài]');
const dataPath = `${root}data/exercises.json`;
const data = JSON.parse(readFileSync(dataPath, 'utf8'));
const list = Array.isArray(data) ? data : data.exercises;

/** Đoán mã bài từ tên tệp (Gemini đặt tên kiểu "gdtc_l_p_6_b_i_th_d_c_li_n_ho_n_nh_p_1_11_vector_svg_360.html"). */
function guessId(file) {
  const n = basename(file).toLowerCase().replace(/\.html?$/, '');
  const grade = Number(n.match(/(?:^|_)l(?:o|_)?p_(\d)(?:_|$)/)?.[1] || n.match(/lop_?(\d)/)?.[1]);
  if (!grade) return null;
  const seq = list.filter((e) => e.grade === grade && e.scoring?.mode === 'sequence');
  const range = n.match(/nh(?:i|_)?p_(\d+)_(\d+)/);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    const hit = seq.find((e) => new RegExp(`nhịp ${a} đến nhịp ${b}\\b`, 'i').test(e.title || ''));
    if (hit) return hit.id;
  }
  const part = Number(n.match(/ph(?:a|_)?n_(\d)/)?.[1] || n.match(/(?:^|_)b(?:a|_)?i_(\d)(?:_|$)/)?.[1]);
  if (part && (grade === 8 || grade === 9)) {
    const hit = seq.find((e) => e.id === `g${grade}-nhip-dieu-${part}`);
    if (hit) return hit.id;
  }
  return null;
}

const jobs = args.length === 2 && !args[1].endsWith('.html') ? [[args[0], args[1]]] : args.map((f) => [f, guessId(f)]);
mkdirSync(`${root}figures3d`, { recursive: true });
mkdirSync(`${root}tools/gemini-src`, { recursive: true });
let raw = readFileSync(dataPath, 'utf8');
for (const [file, id] of jobs) {
  if (!id) fail(`Không đoán được bài cho "${basename(file)}". Ghi rõ: node tools/import-360-figure.mjs "${file}" <mã-bài>`);
  if (!list.some((e) => e.id === id)) fail(`Không có bài "${id}" trong data/exercises.json.`);
  let html = readFileSync(file, 'utf8');
  if (!/const\s+appState\s*=/.test(html) || !/function\s+renderStage\s*\(/.test(html) || !/id="stageSvg"/.test(html)) {
    fail(`${basename(file)}: không phải tệp "Vector SVG 2.5D 360°" (thiếu appState / renderStage / #stageSvg).`);
  }
  copyFileSync(file, `${root}tools/gemini-src/${id}.360.html`);
  html = html.replace(/\s*<script src="\.\.\/js\/(?:svg360|fig3d)-bridge\.js[^"]*"><\/script>/g, '');
  const tag = '<script src="../js/svg360-bridge.js"></script>';
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${tag}\n</body>`) : `${html}\n${tag}\n`;
  writeFileSync(`${root}figures3d/${id}.html`, html);
  // bật figure3d cho bài (giữ nguyên định dạng tệp JSON)
  const ex = list.find((e) => e.id === id);
  if (!ex.figure3d) {
    const re = new RegExp(`("id":\\s*"${id.replace(/[-]/g, '\\-')}",\\s*\\n)(\\s*)`);
    if (!re.test(raw)) fail(`Không chèn được "figure3d" cho ${id} — thêm tay dòng "figure3d": true,`);
    raw = raw.replace(re, (m, a, ind) => `${a}${ind}"figure3d": true,\n${ind}`);
    ex.figure3d = true;
  }
  console.log(`✅ ${basename(file).slice(0, 60)} → figures3d/${id}.html`);
}
writeFileSync(dataPath, raw);
