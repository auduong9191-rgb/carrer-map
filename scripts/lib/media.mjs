// ============================================================================
// MEDIA — ffmpeg: dựng ảnh Bài viết, dựng Clip, xử lý nhạc nền, lọc ảnh báo.
// ============================================================================
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { optionalEnv, SO_SLIDE_CLIP, GIAY_MOI_SLIDE_CLIP, CLIP_TRANG2_QUY_CACH } from "./cau-hinh.mjs";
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

// ==================== DỰNG CLIP — mô hình 3 trang, chốt 27/8/2026 ====================
// Trang 1 Hook (0 → T1) · Trang 2 Nội dung (T1 → T2, tối đa 10-14 dòng, safe zone
// 15-20%, không hook) · Trang 3 CTA (T2 → hết, đọc từ [GHI CHÚ CUỐI] — câu CTA do
// agent Nội dung viết theo bảng đã chốt: Follow / "liên hệ Admin đặt lịch luận bài"
// / "theo dõi phần tiếp theo". KHÔNG BAO GIỜ mời test/mua ở Clip — đó là việc của
// Bài viết. Nếu [GHI CHÚ CUỐI] rỗng thì dùng câu Follow mặc định).
//
// Không còn khối nền đặc sau chữ — chữ nằm thẳng trên nền (ảnh tĩnh HOẶC video động
// từ Canva, tự nhận theo đuôi file), có viền đen mỏng để luôn đọc được bất kể nền
// sáng/tối, không cần tính độ tương phản động. Chữ hiện dần theo từng dòng/từng ý,
// không còn hiện tĩnh ngay từ khung đầu. Không còn giọng đọc (AN_GIONG_DOC_CLIP đã
// chốt bỏ hẳn) — chỉ còn nhạc nền.
const MAU_TRANG = "0xFFFFFF";
const mauNhan = (nhanManh) => (nhanManh ? "0xFF6B57" : "0xF2C14E"); // đỏ cam khi nhấn mạnh, vàng gold mặc định

// Câu Follow cố định (tầng 1, "luôn có" — chốt với Âu Dương 27/8). Đặt cứng ở đây
// thay vì để Gemini tự viết mỗi lần — tránh lệch chữ, và agent Viết nội dung không
// cần sửa gì để dùng đúng CTA. cardNote vẫn ghi đè được nếu sau này cần câu khác
// (VD "mời theo dõi phần tiếp theo" cho clip giữa chuỗi nhiều phần).
const CTA_FOLLOW_MAC_DINH = "Follow Cùng con định hướng để xem thêm nhiều thông tin thú vị về thần số học nhé.";

const AN_TOAN_Y = Math.round(1920 * CLIP_TRANG2_QUY_CACH.safeZoneTyLe);
const CAO_VUNG_AN_TOAN = 1920 - AN_TOAN_Y * 2;
const LE_TRAI = 80;
const RONG_CHU = 1080 - LE_TRAI * 2;
// Sàn cỡ chữ — cố tình đặt cao hơn hẳn mức "24-28pt" trong quy cách, để chắc chắn
// đạt yêu cầu dù đọc "pt" theo nghĩa nào (px canvas hay pt in ấn quy đổi ~96dpi).
const CV_CHITIET_SAN = 38, CV_TIEUDE_SAN = 46;

const DUOI_VIDEO_NEN = new Set([".mp4", ".mov", ".webm", ".m4v"]);
const laNenVideo = (p) => DUOI_VIDEO_NEN.has(path.extname(p).toLowerCase());

// Không còn phụ thuộc độ dài nội dung — luôn đúng 3 trang × GIAY_MOI_SLIDE_CLIP giây
// (đã chốt 27/8, "chấp nhận đánh cược" watch-time, xem báo cáo tuần để theo dõi rủi
// ro này). Nội dung dài hơn chỗ chứa thì bị CẮT BỚT trong dungClip, không kéo dài clip.
export function uocThoiLuong() {
  return SO_SLIDE_CLIP * GIAY_MOI_SLIDE_CLIP;
}

export async function dungClip({
  anhNenPath, cardTitle, cardItems, cardNote, nhanManh, nhomNhac = "chung", outputPath,
}) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-clip-"));
  try {
    const nhan = mauNhan(nhanManh);
    const T1 = GIAY_MOI_SLIDE_CLIP;
    const T2 = GIAY_MOI_SLIDE_CLIP * 2;
    const TONG_GIAY = GIAY_MOI_SLIDE_CLIP * SO_SLIDE_CLIP;

    let idx = 0;
    const fileChu = async (nd) => {
      const p = path.join(dir, `t${idx++}.txt`);
      await writeFile(p, nd, "utf8");
      return p;
    };

    // ---- TRANG 2: co cỡ chữ trước, hết cỡ mà vẫn dư dòng thì cắt bớt ý cuối ----
    // (10-14 dòng TÍNH CẢ khoảng ngắt đoạn giữa các ý — quy cách đã chốt 27/8).
    let cvTieuDe = 44, cvChiTiet = 34;
    let mucDung = (cardItems || []).slice();
    let khoiMuc = [], tongDong = 0, biCat = false;
    for (;;) {
      khoiMuc = mucDung.map((m) => ({
        heading: ngatDong(m.heading, Math.max(6, Math.floor(RONG_CHU / (cvTieuDe * 0.62)))),
        chiTiet: m.detail ? ngatDong(m.detail, Math.max(6, Math.floor(RONG_CHU / (cvChiTiet * 0.53)))) : [],
      }));
      tongDong = khoiMuc.reduce((s, b) => s + b.heading.length + b.chiTiet.length + 1, 0); // +1 = dòng ngắt đoạn
      if (tongDong <= CLIP_TRANG2_QUY_CACH.soDongToiDa || mucDung.length === 0) break;
      if (cvChiTiet > CV_CHITIET_SAN || cvTieuDe > CV_TIEUDE_SAN) {
        cvTieuDe = Math.max(CV_TIEUDE_SAN, cvTieuDe - 2);
        cvChiTiet = Math.max(CV_CHITIET_SAN, cvChiTiet - 2);
        continue;
      }
      if (mucDung.length <= 1) break; // còn đúng 1 ý mà vẫn dư dòng thì chịu, không cắt về 0
      mucDung = mucDung.slice(0, -1);
      biCat = true;
    }
    const soMucBoBot = Math.max(0, (cardItems || []).length - mucDung.length);

    // ---- Nền: ảnh tĩnh (Ken Burns cũ) hoặc video động Canva (lặp cho đủ giây) ----
    const nenLaVideo = laNenVideo(anhNenPath);
    const fps = 25, tongKhung = Math.max(1, Math.round(TONG_GIAY * fps));

    let coLogo = true;
    try { await readFile(LOGO_SANG); } catch { coLogo = false; }

    const inputs = nenLaVideo
      ? ["-stream_loop", "-1", "-i", anhNenPath]
      : ["-loop", "1", "-i", anhNenPath];
    let idxLogo = null;
    if (coLogo) { inputs.push("-i", LOGO_SANG); idxLogo = 1; }

    const loc = [];
    loc.push(
      nenLaVideo
        ? `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[bg]`
        : `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=6,eq=brightness=-0.06,` +
          `zoompan=z='min(zoom+0.0004,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${tongKhung}:s=1080x1920:fps=${fps}[bg]`
    );
    let last = "bg";

    // ---- TRANG 1 — HOOK (0 → T1) ----
    // Công thức nội dung (agent Nội dung viết): [Số đếm cụ thể] + [chủ đề] của
    // [nhóm quen thuộc] — VD "9 TẬT XẤU của các con số thần số học". Có số ở đầu
    // thì tách số ra to riêng kiểu mockup; không có số thì tô màu nhấn dòng đầu.
    const soDau = String(cardTitle || "").match(/^(\d+)\s+(.*)$/);
    if (soDau) {
      const [, so, conLai] = soDau;
      const dongConLai = ngatDong(conLai, Math.max(6, Math.floor((RONG_CHU - 260) / (58 * 0.62))));
      const fSo = await fileChu(so);
      loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${fSo}:fontcolor=${nhan}:fontsize=170:borderw=6:bordercolor=black@0.6:x=${LE_TRAI}:y=1120:enable='between(t,0,${T1})':alpha='if(lt(t,0.3),0,1)'[hk0]`);
      last = "hk0";
      let y = 1180;
      for (let i = 0; i < dongConLai.length; i++) {
        const f = await fileChu(dongConLai[i]);
        loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${f}:fontcolor=${MAU_TRANG}:fontsize=58:borderw=5:bordercolor=black@0.6:x=280:y=${y}:enable='between(t,0,${T1})':alpha='if(lt(t,${(0.5 + i * 0.35).toFixed(2)}),0,1)'[hk${i + 1}]`);
        last = `hk${i + 1}`; y += 76;
      }
    } else if (cardTitle) {
      const dong = ngatDong(cardTitle, Math.max(6, Math.floor(RONG_CHU / (60 * 0.62)))).slice(0, 4);
      const caoKhoi = dong.length * 76;
      let y = Math.max(AN_TOAN_Y, Math.round(AN_TOAN_Y + (CAO_VUNG_AN_TOAN - caoKhoi) / 2));
      for (let i = 0; i < dong.length; i++) {
        const f = await fileChu(dong[i]);
        const mau = i === 0 ? nhan : MAU_TRANG;
        loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${f}:fontcolor=${mau}:fontsize=60:borderw=5:bordercolor=black@0.6:x=${LE_TRAI}:y=${y}:enable='between(t,0,${T1})':alpha='if(lt(t,${(0.3 + i * 0.35).toFixed(2)}),0,1)'[hk${i}]`);
        last = `hk${i}`; y += 76;
      }
    }

    // ---- TRANG 2 — NỘI DUNG (T1 → T2), căn giữa vùng an toàn, KHÔNG hook ----
    {
      const caoDong = (b) => b.heading.length * cvTieuDe * 1.28 + b.chiTiet.length * cvChiTiet * 1.28 + 26;
      const caoKhoi = khoiMuc.reduce((s, b) => s + caoDong(b), 0);
      let y = Math.max(AN_TOAN_Y, Math.round(AN_TOAN_Y + (CAO_VUNG_AN_TOAN - caoKhoi) / 2));
      let doTre = 0.3;
      for (let i = 0; i < khoiMuc.length; i++) {
        const b = khoiMuc[i];
        if (b.heading.length) {
          const fh = await fileChu(b.heading.join("\n"));
          loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${fh}:fontcolor=${MAU_TRANG}:fontsize=${cvTieuDe}:line_spacing=8:x=${LE_TRAI}:y=${y}:enable='between(t,${T1},${T2})':alpha='if(lt(t,${(T1 + doTre).toFixed(2)}),0,1)'[nd${i}h]`);
          last = `nd${i}h`; y += b.heading.length * cvTieuDe * 1.28;
        }
        if (b.chiTiet.length) {
          const fd = await fileChu(b.chiTiet.join("\n"));
          loc.push(`[${last}]drawtext=fontfile=${FONT_THUONG}:textfile=${fd}:fontcolor=${MAU_TRANG}:fontsize=${cvChiTiet}:line_spacing=6:x=${LE_TRAI}:y=${y}:enable='between(t,${T1},${T2})':alpha='if(lt(t,${(T1 + doTre + 0.15).toFixed(2)}),0,1)'[nd${i}d]`);
          last = `nd${i}d`; y += b.chiTiet.length * cvChiTiet * 1.28;
        }
        y += 26;
        doTre += 0.7;
      }
    }

    // ---- TRANG 3 — CTA (T2 → hết), căn giữa khung hình ----
    // Mặc định luôn dùng câu Follow cố định (CTA_FOLLOW_MAC_DINH, chốt 27/8) —
    // không cần noi-dung.mjs viết gì thêm. cardNote ("[GHI CHÚ CUỐI]" trên Notion)
    // giờ là chỗ GHI ĐÈ CTA cho trường hợp khác (VD clip giữa chuỗi nhiều phần thì
    // ghi "mời theo dõi phần tiếp theo" vào đó) — để trống thì tự dùng câu Follow.
    {
      const ctaRaw = (cardNote || CTA_FOLLOW_MAC_DINH).trim();
      const dongCta = ngatDong(ctaRaw, Math.max(8, Math.floor(RONG_CHU / (46 * 0.62)))).slice(0, 3);
      const coDong = dongCta.map((_, i) => (i === 0 ? 52 : 42));
      const caoKhoi = coDong.reduce((s, cv) => s + Math.round(cv * 1.3), 0);
      let y = Math.max(AN_TOAN_Y, Math.round(960 - caoKhoi / 2));
      for (let i = 0; i < dongCta.length; i++) {
        const f = await fileChu(dongCta[i]);
        const mau = i === 0 ? nhan : MAU_TRANG;
        const cv = coDong[i];
        loc.push(`[${last}]drawtext=fontfile=${FONT_DAM}:textfile=${f}:fontcolor=${mau}:fontsize=${cv}:borderw=5:bordercolor=black@0.6:x=(w-text_w)/2:y=${y}:enable='between(t,${T2},${TONG_GIAY})':alpha='if(lt(t,${(T2 + 0.3 + i * 0.3).toFixed(2)}),0,1)'[cta${i}]`);
        last = `cta${i}`; y += Math.round(cv * 1.3);
      }
    }

    // ---- Watermark nhỏ ở góc — xuyên suốt cả 3 trang ----
    if (idxLogo !== null) {
      const wmW = Math.round(1080 * 0.16);
      loc.push(`[${idxLogo}:v]scale=${wmW}:-1,format=rgba,colorchannelmixer=aa=0.9[wm]`);
      loc.push(`[${last}][wm]overlay=48:56[final]`);
      last = "final";
    }

    // ---- ÂM THANH — chỉ nhạc nền, không còn giọng đọc (AN_GIONG_DOC_CLIP) ----
    const idxTiepTheo = idxLogo !== null ? 2 : 1;
    const phanAm = [];
    let mapAm;
    const nhac = await chonNhac(nhomNhac, TONG_GIAY);
    if (nhac) {
      inputs.push("-i", nhac.duongDan);
      phanAm.push(
        `[${idxTiepTheo}:a]atrim=start=${nhac.batDau}:end=${(nhac.batDau + TONG_GIAY).toFixed(2)},asetpts=PTS-STARTPTS,` +
        `apad=whole_dur=${TONG_GIAY.toFixed(2)},loudnorm=I=-16:TP=-2:LRA=7,volume=1.0,` +
        `afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, TONG_GIAY - 1.5).toFixed(2)}:d=1.5[music]`
      );
      mapAm = "[music]";
    } else {
      inputs.push("-f", "lavfi", "-t", TONG_GIAY.toFixed(2), "-i", "anullsrc=r=48000:cl=stereo");
      mapAm = `${idxTiepTheo}:a`;
      ghiCanhBao({ muc: "nhe", nguon: "Clip", viec: "Không có nhạc nền", chiTiet: "assets/music/ trống — clip sẽ câm." });
    }

    await chay("ffmpeg", [
      "-y", ...inputs,
      "-filter_complex", [...loc, ...phanAm].join(";"),
      "-map", `[${last}]`, "-map", mapAm,
      "-t", TONG_GIAY.toFixed(2),
      "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
      "-r", String(fps), "-c:a", "aac", "-b:a", "128k", "-shortest", outputPath,
    ], { maxBuffer: 200 * 1024 * 1024 });

    return { buffer: await readFile(outputPath), biCat, soMucBoBot };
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
