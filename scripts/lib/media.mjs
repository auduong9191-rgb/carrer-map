// ============================================================================
// MEDIA — ffmpeg: dựng ảnh Bài viết, dựng Clip, xử lý nhạc nền, lọc ảnh báo.
// ============================================================================
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { optionalEnv, CLIP_GIAY_MIN, CLIP_GIAY_MAX } from "./cau-hinh.mjs";
import { ghiCanhBao } from "./canh-bao.mjs";

const chay = promisify(execFile);
const GOC = process.cwd();

const FONT_DAM = optionalEnv("CLIP_FONT_BOLD_PATH", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf");
const FONT_THUONG = optionalEnv("CLIP_FONT_REGULAR_PATH", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf");
const THU_MUC_NHAC = optionalEnv("CLIP_MUSIC_DIR", path.join(GOC, "assets", "music"));
const THU_MUC_NEN = optionalEnv("BACKGROUNDS_DIR", path.join(GOC, "assets", "backgrounds"));
const LOGO_SANG = optionalEnv("LOGO_LIGHT_PATH", path.join(GOC, "assets", "logo", "tiara-logo-light.png"));

// ==================== TIỆN ÍCH ====================
export async function thoiLuong(file) {
  const { stdout } = await chay("ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]);
  const s = parseFloat(stdout.trim());
  if (!s || Number.isNaN(s)) throw new Error(`Không đọc được thời lượng: ${file}`);
  return s;
}

export async function kichThuocAnh(file) {
  const { stdout } = await chay("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", file,
  ]);
  const [w, h] = stdout.trim().split("x").map(Number);
  if (!w || !h) throw new Error(`Không đọc được kích thước ảnh: ${file}`);
  return { w, h };
}

function ngatDong(text, soKyTuMoiDong) {
  const tu = String(text || "").split(/\s+/).filter(Boolean);
  const dong = [];
  let cur = "";
  for (const t of tu) {
    const thu = cur ? `${cur} ${t}` : t;
    if (thu.length > soKyTuMoiDong && cur) { dong.push(cur); cur = t; }
    else cur = thu;
  }
  if (cur) dong.push(cur);
  return dong.length ? dong : [""];
}

// ==================== KHO ẢNH NỀN ====================
let _cauHinhNen = null;
async function docCauHinhNen() {
  if (_cauHinhNen) return _cauHinhNen;
  const raw = await readFile(path.join(THU_MUC_NEN, "backgrounds.json"), "utf8");
  _cauHinhNen = JSON.parse(raw);
  return _cauHinhNen;
}

export async function chonAnhNen(loai /* "baiViet" | "clip" */, hatGiong = "") {
  const cf = await docCauHinhNen();
  const nhom = cf[loai];
  if (!nhom?.anh?.length) throw new Error(`backgrounds.json không có ảnh cho nhóm "${loai}"`);
  // Chọn theo hạt giống (thường là page id) — cùng một bài chạy lại vẫn ra cùng
  // tấm nền, tiện khi phải đăng lại. Không có hạt giống thì chọn ngẫu nhiên.
  let idx;
  if (hatGiong) {
    let h = 0;
    for (const c of String(hatGiong)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    idx = h % nhom.anh.length;
  } else {
    idx = Math.floor(Math.random() * nhom.anh.length);
  }
  const ten = nhom.anh[idx];
  return { ten, duongDan: path.join(GOC, nhom.thuMuc, ten), cauHinh: cf };
}

// ==================== DỰNG ẢNH BÀI VIẾT ====================
// Quy tắc: nền → đổ bóng dưới lên → đổ bóng nhẹ mép trên → hook → logo.
// Chữ do ffmpeg vẽ bằng font thật, KHÔNG để AI vẽ chữ vào ảnh (hay sai dấu).
export async function dungAnhBaiViet({ hook, hatGiong }) {
  const { ten, duongDan, cauHinh } = await chonAnhNen("baiViet", hatGiong);
  const c = cauHinh.chuTrenAnh;
  const b = cauHinh.doBong;
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-anh-"));
  try {
    const fileChu = path.join(dir, "hook.txt");
    const dong = ngatDong(hook, c.soKyTuToiDaMoiDong).slice(0, c.soDongToiDa);
    await writeFile(fileChu, dong.join("\n"), "utf8");
    const out = path.join(dir, "out.jpg");

    const grad =
      `color=black:s=1080x1350,format=rgba,geq=` +
      `r=0:g=0:b=0:a='if(lt(Y,${b.duoiLen.batDauTuY}),` +
      `255*${b.trenXuong.doDam}*pow(max(0\\,(${b.trenXuong.ketThucTaiY}-Y))/${b.trenXuong.ketThucTaiY},${b.trenXuong.doCong}),` +
      `255*${b.duoiLen.doDam}*pow((Y-${b.duoiLen.batDauTuY})/${1350 - b.duoiLen.batDauTuY},${b.duoiLen.doCong}))'`;

    await chay("ffmpeg", [
      "-y", "-i", duongDan, "-i", LOGO_SANG,
      "-filter_complex",
      `[0:v]scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350,setsar=1[bg];` +
        `${grad}[g];[bg][g]overlay=0:0[d];` +
        `[1:v]scale=${cauHinh.logo.rong}:-1,format=rgba[l];` +
        `[d][l]overlay=${cauHinh.logo.x}:${cauHinh.logo.y}[wl];` +
        `[wl]drawtext=fontfile=${FONT_DAM}:textfile=${fileChu}:fontcolor=${c.mauChu}:` +
        `fontsize=${c.coChu}:line_spacing=${c.giangDong}:x=${c.leTrai}:y=h-th-${c.cachDay}[o]`,
      "-map", "[o]", "-frames:v", "1", "-update", "1", "-q:v", "3", out,
    ], { maxBuffer: 64 * 1024 * 1024 });

    return { buffer: await readFile(out), tenAnhNen: ten };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Ảnh thật từ báo: chỉ crop về 4:5 + dán logo, KHÔNG ghép chữ, KHÔNG đổ bóng —
// giữ nguyên ảnh báo, caption đã có câu trích nguồn.
export async function chuanHoaAnhBao(imageBuffer) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-baochi-"));
  try {
    const inp = path.join(dir, "in"); const out = path.join(dir, "out.jpg");
    await writeFile(inp, imageBuffer);
    await chay("ffmpeg", [
      "-y", "-i", inp,
      "-vf", "scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350,setsar=1",
      "-frames:v", "1", "-update", "1", "-q:v", "3", out,
    ]);
    return readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ==================== BỐN CỬA LỌC ẢNH BÁO ====================
// Cửa 1 — chỉ nhận URL bài báo thật, loại trang chủ và trang chuyên mục.
// Đây là đường đi chính của lỗi "ảnh lấy về là logo của báo": Nguồn tham khảo
// đôi khi là URL trang chủ, mà trang chủ thì og:image gần như luôn là logo.
export function laUrlBaiBao(url) {
  try {
    const u = new URL(url);
    const duong = u.pathname.replace(/\/+$/, "");
    if (!duong || duong === "/") return false;
    const doan = duong.split("/").filter(Boolean);
    if (doan.length === 0) return false;
    const cuoi = doan[doan.length - 1];
    // Bài báo thật gần như luôn có slug dài, hoặc mã số bài, hoặc đuôi .htm/.html
    return cuoi.length >= 20 || /\d{5,}/.test(cuoi) || /\.(htm|html)$/i.test(cuoi);
  } catch {
    return false;
  }
}

const TU_KHOA_LOAI = /logo|default|avatar|placeholder|no[-_]?image|og[-_]?image|share|thumb[-_]?default|banner/i;

// Cửa 2 — ưu tiên ảnh trong thân bài hơn og:image. og:image mới là chỗ hay bị
// nhét logo mặc định; ảnh trong <figure>/<article> gần như luôn là ảnh thật.
export async function timAnhTrongBai(pageUrl) {
  try {
    const res = await fetch(pageUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TiaraEduBot/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    const ungVien = [];
    const than = html.match(/<(?:article|main)[\s\S]{0,200000}?<\/(?:article|main)>/i)?.[0] || html;
    for (const m of than.matchAll(/<img[^>]+>/gi)) {
      const tag = m[0];
      const src = tag.match(/(?:data-src|data-original|src)=["']([^"']+)["']/i)?.[1];
      if (!src) continue;
      const w = parseInt(tag.match(/width=["']?(\d+)/i)?.[1] || "0", 10);
      ungVien.push({ src, w });
    }
    ungVien.sort((a, b) => b.w - a.w);
    for (const uv of ungVien) {
      if (TU_KHOA_LOAI.test(uv.src)) continue;
      const abs = chuanHoaUrl(uv.src, pageUrl);
      if (abs) return abs;
    }

    const og =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
    if (og && !TU_KHOA_LOAI.test(og)) return chuanHoaUrl(og, pageUrl);
    return null;
  } catch {
    return null;
  }
}

function chuanHoaUrl(src, base) {
  try {
    let u = src.replace(/&amp;/g, "&").trim();
    if (u.startsWith("//")) u = "https:" + u;
    else if (u.startsWith("/")) u = new URL(u, base).toString();
    if (!/^https?:\/\//i.test(u)) return null;
    return u;
  } catch { return null; }
}

// Cửa 3 — lọc kỹ thuật. Logo thường nhỏ, nhẹ, hoặc vuông chằn chặn.
export async function taiVaLocAnh(imageUrl) {
  const res = await fetch(imageUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TiaraEduBot/1.0)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Tải ảnh thất bại: HTTP ${res.status}`);
  const ct = res.headers.get("content-type") || "";
  if (!ct.startsWith("image/")) throw new Error(`Không phải ảnh (Content-Type: ${ct || "không rõ"})`);
  const buf = Buffer.from(await res.arrayBuffer());

  // Ngưỡng cũ là 2000 byte — một file logo PNG 20KB vượt qua thoải mái.
  if (buf.length < 30000) throw new Error(`File chỉ ${Math.round(buf.length / 1024)}KB — quá nhẹ, nhiều khả năng là logo`);

  const dir = await mkdtemp(path.join(tmpdir(), "tiara-loc-"));
  try {
    const p = path.join(dir, "a");
    await writeFile(p, buf);
    const { w, h } = await kichThuocAnh(p);
    if (w < 600) throw new Error(`Chỉ rộng ${w}px — quá nhỏ để làm ảnh bài đăng`);
    if (Math.abs(w / h - 1) < 0.02 && w < 1000) throw new Error(`Vuông ${w}x${h} — dáng điển hình của logo/avatar`);
    return { buffer: buf, w, h, mime: ct };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ==================== NHẠC NỀN ====================
let _cauHinhNhac = null;
async function docCauHinhNhac() {
  if (_cauHinhNhac) return _cauHinhNhac;
  try {
    _cauHinhNhac = JSON.parse(await readFile(path.join(THU_MUC_NHAC, "music.json"), "utf8"));
  } catch {
    _cauHinhNhac = { nhomMacDinh: "chung", bai: [] };
  }
  return _cauHinhNhac;
}

// Chọn nhạc theo nhóm nội dung, rồi chọn một ĐOẠN NGẪU NHIÊN trong vùng dùng được.
// Bản cũ luôn cắt từ giây 0 nên 21 clip/tuần nghe giống hệt nhau — và giây 0 lại
// hay là đoạn dạo đầu nhẹ nhất của bài.
async function chonNhac(nhom, thoiLuongCan) {
  const cf = await docCauHinhNhac();
  let ds = (cf.bai || []).filter((b) => b.nhom === nhom);
  if (ds.length === 0) ds = (cf.bai || []).filter((b) => b.nhom === (cf.nhomMacDinh || "chung"));
  if (ds.length === 0) ds = cf.bai || [];
  if (ds.length === 0) {
    // Chưa cấu hình thì quét thẳng thư mục, coi như bắt đầu từ 0.
    try {
      const files = (await readdir(THU_MUC_NHAC)).filter((f) => /\.(mp3|wav|m4a)$/i.test(f));
      if (!files.length) return null;
      const f = files[Math.floor(Math.random() * files.length)];
      return { duongDan: path.join(THU_MUC_NHAC, f), batDau: 0 };
    } catch { return null; }
  }
  const bai = ds[Math.floor(Math.random() * ds.length)];
  const duongDan = path.join(THU_MUC_NHAC, bai.file);
  const vung = Math.max(0, (bai.keoDai || 0) - thoiLuongCan);
  const batDau = (bai.batDau || 0) + Math.random() * vung;
  return { duongDan, batDau: Math.round(batDau * 10) / 10 };
}

// ==================== DỰNG CLIP ====================
const MAU = {
  pastelNen: "0xF5E9DC", pastelThe: "0xF7D9C4", pastelTieuDe: "0x7A2E2E", pastelChiTiet: "0x3A2A22",
  burgundyNen: "0x7A2E2E", burgundyThe: "0x8C3A3A", burgundyTieuDe: "0xF7D9C4", burgundyChiTiet: "0xF3E4DA",
};

// Clip 15–20 giây (bản cũ là 6–10s — 7 giây không đủ đọc hết 3 ý, và watch-time
// quá ngắn thì Reels phân phối kém).
export function uocThoiLuong({ cardTitle, cardItems, cardNote }) {
  const soKyTu =
    (cardTitle || "").length +
    (cardItems || []).reduce((s, i) => s + (i.heading || "").length + (i.detail || "").length, 0) +
    (cardNote || "").length;
  const giay = soKyTu / 11 + 5;
  return Math.max(CLIP_GIAY_MIN, Math.min(CLIP_GIAY_MAX, Math.round(giay)));
}

export async function dungClip({
  anhNenPath, cardTitle, cardItems, cardNote, nhanManh,
  giongDocWav, thoiLuongGiay, nhomNhac = "chung", outputPath,
}) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-clip-"));
  try {
    const mau = nhanManh
      ? { nen: MAU.burgundyNen, the: MAU.burgundyThe, tieuDe: MAU.burgundyTieuDe, chiTiet: MAU.burgundyChiTiet }
      : { nen: MAU.pastelNen, the: MAU.pastelThe, tieuDe: MAU.pastelTieuDe, chiTiet: MAU.pastelChiTiet };

    const THE_W = 960, PAD_X = 100, GAP_MUC = 30, PAD_TREN = 70, PAD_DUOI = 70, GAP_TD = 46, GIAN = 1.3;
    const rongND = THE_W - PAD_X * 2;
    const HE_DAM = 0.62, HE_THUONG = 0.53;
    const CAO_TOI_DA = 1920 - 160;

    const mucGiu = (cardItems || []).slice(0, 3);
    const biCat = (cardItems || []).length > 3;

    let scale = 1, cvTieuDe, cvHeading, cvChiTiet, cvNote;
    let dongTieuDe, khoiMuc, dongNote, caoTieuDe, caoMuc, caoNote, caoThe;
    for (;;) {
      cvTieuDe = Math.round(50 * scale); cvHeading = Math.round(38 * scale);
      cvChiTiet = Math.round(31 * scale); cvNote = Math.round(29 * scale);
      dongTieuDe = ngatDong(cardTitle, Math.max(6, Math.floor(rongND / (cvTieuDe * HE_DAM))));
      khoiMuc = mucGiu.map((m) => ({
        heading: ngatDong(`✓ ${m.heading}`, Math.max(6, Math.floor(rongND / (cvHeading * HE_DAM)))),
        chiTiet: m.detail ? ngatDong(m.detail, Math.max(6, Math.floor(rongND / (cvChiTiet * HE_THUONG)))) : [],
      }));
      dongNote = !biCat && cardNote ? ngatDong(cardNote, Math.max(6, Math.floor((rongND - 60) / (cvNote * HE_THUONG)))) : [];
      caoTieuDe = dongTieuDe.length * cvTieuDe * GIAN;
      caoMuc = khoiMuc.reduce((s, b) => s + b.heading.length * cvHeading * GIAN + 8 + b.chiTiet.length * cvChiTiet * GIAN + GAP_MUC, 0);
      caoNote = dongNote.length ? dongNote.length * cvNote * GIAN + 50 : 0;
      caoThe = Math.round(PAD_TREN + caoTieuDe + GAP_TD + caoMuc + caoNote + PAD_DUOI);
      if (caoThe <= CAO_TOI_DA || scale <= 0.6) break;
      scale = Math.round((scale - 0.1) * 10) / 10;
    }

    const theX = Math.round((1080 - THE_W) / 2);
    const theY = Math.max(40, Math.round((1920 - caoThe) / 2));
    const GIAY_SLIDE2 = biCat ? Math.min(4, Math.max(2.5, thoiLuongGiay * 0.2)) : 0;
    const ketSlide1 = thoiLuongGiay - GIAY_SLIDE2;
    const s1 = biCat ? `:enable='between(t,0,${ketSlide1.toFixed(2)})'` : "";

    let idx = 0;
    const fileChu = async (nd) => {
      const p = path.join(dir, `t${idx++}.txt`);
      await writeFile(p, nd, "utf8");
      return p;
    };

    const fps = 25, tongKhung = Math.max(1, Math.round(thoiLuongGiay * fps));
    const loc = [];
    loc.push(
      `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=6,eq=brightness=-0.06,` +
      `zoompan=z='min(zoom+0.0004,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${tongKhung}:s=1080x1920:fps=${fps}[bg]`
    );
    let last = "bg";
    loc.push(`[${last}]drawbox=x=${theX}:y=${theY}:w=${THE_W}:h=${caoThe}:color=${mau.the}@0.97:t=fill${s1}[panel]`);
    last = "panel";

    let y = theY + PAD_TREN;
    const fTitle = await fileChu(dongTieuDe.join("\n"));
    loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${fTitle}:fontcolor=${mau.tieuDe}:fontsize=${cvTieuDe}:line_spacing=12:x=${theX + PAD_X}:y=${y}${s1}[t0]`);
    last = "t0"; y += caoTieuDe + GAP_TD;

    for (let i = 0; i < khoiMuc.length; i++) {
      const b = khoiMuc[i];
      const fh = await fileChu(b.heading.join("\n"));
      loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${fh}:fontcolor=${mau.tieuDe}:fontsize=${cvHeading}:line_spacing=8:x=${theX + PAD_X}:y=${y}${s1}[h${i}]`);
      last = `h${i}`; y += b.heading.length * cvHeading * GIAN + 8;
      if (b.chiTiet.length) {
        const fd = await fileChu(b.chiTiet.join("\n"));
        loc.push(`[${last}]drawtext=fontfile=${FONT_THUONG}:textfile=${fd}:fontcolor=${mau.chiTiet}:fontsize=${cvChiTiet}:line_spacing=8:x=${theX + PAD_X}:y=${y}${s1}[d${i}]`);
        last = `d${i}`; y += b.chiTiet.length * cvChiTiet * GIAN;
      }
      y += GAP_MUC;
    }

    if (dongNote.length) {
      const fn = await fileChu(dongNote.join("\n"));
      loc.push(`[${last}]drawbox=x=${theX + 40}:y=${y}:w=${THE_W - 80}:h=${caoNote - 10}:color=${mau.tieuDe}@0.10:t=fill${s1}[nbox]`);
      loc.push(`[nbox]drawtext=fontfile=${FONT_DAM}:textfile=${fn}:fontcolor=${mau.tieuDe}:fontsize=${cvNote}:line_spacing=6:x=${theX + 70}:y=${y + 25}${s1}[vout]`);
      last = "vout";
    } else {
      loc.push(`[${last}]null[vout]`); last = "vout";
    }

    if (biCat) {
      // KHÔNG dùng emoji trong drawtext — font Noto không có glyph emoji màu,
      // ffmpeg vẽ ra ô vuông trống.
      const tdDong = ngatDong("CÒN TIẾP TRONG CAPTION", Math.max(6, Math.floor(rongND / (cvHeading * HE_DAM))));
      const noiDung = ngatDong("Đọc trọn vẹn nội dung ở phần chú thích ngay bên dưới bài viết này nhé", Math.max(6, Math.floor(rongND / (cvChiTiet * HE_THUONG))));
      const caoTD = tdDong.length * cvHeading * GIAN, caoND = noiDung.length * cvChiTiet * GIAN;
      const PAD = 70, GAP = 30;
      const caoThe2 = Math.round(PAD * 2 + caoTD + GAP + caoND);
      const y2 = Math.max(40, Math.round((1920 - caoThe2) / 2));
      const s2 = `:enable='between(t,${ketSlide1.toFixed(2)},${thoiLuongGiay.toFixed(2)})'`;
      loc.push(`[${last}]drawbox=x=${theX}:y=${y2}:w=${THE_W}:h=${caoThe2}:color=${mau.the}@0.97:t=fill${s2}[cp]`);
      const f1 = await fileChu(tdDong.join("\n"));
      loc.push(`[cp]drawtext=fontfile=${FONT_DAM}:textfile=${f1}:fontcolor=${mau.tieuDe}:fontsize=${cvHeading}:line_spacing=10:x=${theX + PAD_X}:y=${y2 + PAD}${s2}[ct0]`);
      const f2 = await fileChu(noiDung.join("\n"));
      loc.push(`[ct0]drawtext=fontfile=${FONT_THUONG}:textfile=${f2}:fontcolor=${mau.chiTiet}:fontsize=${cvChiTiet}:line_spacing=8:x=${theX + PAD_X}:y=${y2 + PAD + caoTD + GAP}${s2}[vout2]`);
      last = "vout2";
    }

    // ---- ÂM THANH ----
    const inputs = ["-loop", "1", "-i", anhNenPath];
    const phanAm = [];
    let idxAm = 1, nhanNhac = null, nhanGiong = null;

    const nhac = await chonNhac(nhomNhac, thoiLuongGiay);
    if (nhac) {
      inputs.push("-i", nhac.duongDan);
      // Chuẩn độ lớn khác nhau tuỳ có giọng đọc hay không:
      //  - Không giọng đọc: nhạc LÀ âm thanh chính, phải ngang mức video khác
      //    trên feed (~-16 LUFS). Bản đầu để -23 rồi nhân 0.5 → ra -31 dB, nghe
      //    nhỏ hẳn so với clip xung quanh.
      //  - Có giọng đọc: nhạc lùi hẳn xuống làm nền, nhường chỗ cho tiếng nói.
      const chuan = giongDocWav ? -30 : -16;
      const vol = giongDocWav ? 0.6 : 1.0;
      // atrim từ điểm ngẫu nhiên · asetpts đưa mốc thời gian về 0 · loudnorm chuẩn
      // hoá độ lớn · fade-in 0.4s tránh tiếng "cụp" khi cắt vào giữa dạng sóng.
      phanAm.push(
        `[${idxAm}:a]atrim=start=${nhac.batDau}:end=${(nhac.batDau + thoiLuongGiay).toFixed(2)},asetpts=PTS-STARTPTS,` +
        `apad=whole_dur=${thoiLuongGiay.toFixed(2)},loudnorm=I=${chuan}:TP=-2:LRA=7,volume=${vol},` +
        `afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, thoiLuongGiay - 1.5).toFixed(2)}:d=1.5[music]`
      );
      nhanNhac = "music"; idxAm++;
    }

    if (giongDocWav) {
      const p = path.join(dir, "voice.wav");
      await writeFile(p, giongDocWav);
      inputs.push("-i", p);
      phanAm.push(
        `[${idxAm}:a]atrim=0:${thoiLuongGiay.toFixed(2)},apad=whole_dur=${thoiLuongGiay.toFixed(2)},` +
        `loudnorm=I=-15:TP=-1.5:LRA=7,volume=1.0,afade=t=out:st=${Math.max(0, thoiLuongGiay - 0.4).toFixed(2)}:d=0.4[voice]`
      );
      nhanGiong = "voice"; idxAm++;
    }

    let mapAm;
    if (nhanNhac && nhanGiong) {
      phanAm.push(`[${nhanNhac}][${nhanGiong}]amix=inputs=2:duration=first:dropout_transition=2[aout]`);
      mapAm = "[aout]";
    } else if (nhanNhac) mapAm = "[music]";
    else if (nhanGiong) mapAm = "[voice]";
    else {
      inputs.push("-f", "lavfi", "-t", thoiLuongGiay.toFixed(2), "-i", "anullsrc=r=48000:cl=stereo");
      mapAm = `${idxAm}:a`; idxAm++;
      ghiCanhBao({ muc: "nhe", nguon: "Clip", viec: "Không có nhạc nền", chiTiet: "assets/music/ trống — clip sẽ câm." });
    }

    // ---- Watermark nhỏ ở góc, không phải khối to giữa màn hình như bản cũ ----
    try {
      await readFile(LOGO_SANG);
      const wmW = Math.round(1080 * 0.18);
      inputs.push("-i", LOGO_SANG);
      loc.push(`[${idxAm}:v]scale=${wmW}:-1,format=rgba,colorchannelmixer=aa=0.55[wm]`);
      loc.push(`[${last}][wm]overlay=48:56[final]`);
      last = "final"; idxAm++;
    } catch { /* thiếu file logo thì bỏ qua, không làm hỏng clip */ }

    await chay("ffmpeg", [
      "-y", ...inputs,
      "-filter_complex", [...loc, ...phanAm].join(";"),
      "-map", `[${last}]`, "-map", mapAm,
      "-t", thoiLuongGiay.toFixed(2),
      "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
      "-r", String(fps), "-c:a", "aac", "-b:a", "128k", "-shortest", outputPath,
    ], { maxBuffer: 200 * 1024 * 1024 });

    return { buffer: await readFile(outputPath), biCat, soMucBoBot: Math.max(0, (cardItems || []).length - 3) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ==================== ĐỊNH DẠNG THẺ CHỮ LƯU TRONG NOTION ====================
const N = {
  tieuDe: "[TIÊU ĐỀ THẺ]", muc: "[DANH SÁCH Ý]", ghiChu: "[GHI CHÚ CUỐI]",
  nhanManh: "[NHẤN MẠNH]", coGiong: "[CÓ GIỌNG ĐỌC]", kichBan: "[KỊCH BẢN GIỌNG ĐỌC]",
};
const THU_TU = Object.values(N);

export function dungTheChu({ cardTitle, cardItems, cardNote, nhanManh, coGiongDoc, kichBanGiongDoc }) {
  const muc = (cardItems || []).map((it, i) => `${i + 1}. ${it.heading}\n${it.detail || ""}`).join("\n");
  return [
    N.tieuDe, cardTitle || "", "", N.muc, muc, "", N.ghiChu, cardNote || "",
    "", N.nhanManh, nhanManh ? "true" : "false",
    "", N.coGiong, coGiongDoc ? "true" : "false",
    "", N.kichBan, kichBanGiongDoc || "",
  ].join("\n");
}

function catGiua(raw, nhan) {
  const i = raw.indexOf(nhan);
  if (i === -1) return "";
  const sau = i + nhan.length;
  let het = raw.length;
  for (const m of THU_TU) {
    if (m === nhan) continue;
    const j = raw.indexOf(m, sau);
    if (j !== -1 && j < het) het = j;
  }
  return raw.slice(sau, het).trim();
}

export function docTheChu(text) {
  const raw = String(text || "");
  const khoiMuc = catGiua(raw, N.muc);
  const cardItems = [];
  if (khoiMuc) {
    for (const c of khoiMuc.split(/\n(?=\d+\.\s)/)) {
      const m = c.match(/^\d+\.\s*(.+?)\n([\s\S]*)$/);
      if (m) cardItems.push({ heading: m[1].trim(), detail: m[2].trim() });
      else if (c.trim()) cardItems.push({ heading: c.replace(/^\d+\.\s*/, "").trim(), detail: "" });
    }
  }
  const kq = {
    cardTitle: catGiua(raw, N.tieuDe),
    cardItems,
    cardNote: catGiua(raw, N.ghiChu),
    nhanManh: catGiua(raw, N.nhanManh) === "true",
    coGiongDoc: catGiua(raw, N.coGiong) === "true",
    kichBanGiongDoc: catGiua(raw, N.kichBan),
  };
  // Kiểm đủ nhãn — nếu Âu Dương lỡ xoá một nhãn khi sửa tay trên Notion thì
  // phải báo, chứ không im lặng dựng clip thiếu phần.
  kq.thieuNhan = [];
  if (!raw.includes(N.tieuDe)) kq.thieuNhan.push(N.tieuDe);
  if (!raw.includes(N.muc)) kq.thieuNhan.push(N.muc);
  return kq;
}
