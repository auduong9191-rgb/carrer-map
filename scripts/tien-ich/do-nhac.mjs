// ============================================================================
// TIỆN ÍCH — dò điểm nhạc vào cho mọi file trong assets/music/ rồi cập nhật
// music.json. Chạy một lần mỗi khi thêm bài mới:  npm run do-nhac
//
// Vì sao không cắt cứng một con số: mỗi bài một kiểu. Đo bộ 5 bài Meta Sound
// Collection thấy Peace mất 11 giây và Everything mất 12 giây mới vào nhạc, còn
// Breaking News vào thẳng từ giây 0. Cắt cứng 10 giây thì vừa hụt bài này vừa
// phí phần hay của bài kia.
// ============================================================================
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const chay = promisify(execFile);
const THU_MUC = path.join(process.cwd(), "assets", "music");

async function main() {
  const files = (await readdir(THU_MUC)).filter((f) => /\.(mp3|wav|m4a)$/i.test(f));
  if (files.length === 0) {
    console.error("Thư mục assets/music/ chưa có file nhạc nào.");
    process.exit(1);
  }

  let cu = { nhomMacDinh: "chung", bai: [] };
  try { cu = JSON.parse(await readFile(path.join(THU_MUC, "music.json"), "utf8")); } catch {}
  const nhomCu = Object.fromEntries((cu.bai || []).map((b) => [b.file, b.nhom]));

  const bai = [];
  for (const f of files) {
    const p = path.join(THU_MUC, f);
    const dai = await thoiLuong(p);
    const batDau = await doDiemNhacVao(p);
    const keoDai = Math.max(5, Math.floor(dai - batDau - 1));
    bai.push({
      file: f,
      ten: f.replace(/\.[^.]+$/, "").replace(/-/g, " "),
      nhom: nhomCu[f] || "chung",
      batDau: Math.round(batDau),
      keoDai,
    });
    console.log(`${f.padEnd(24)} dài ${dai.toFixed(0)}s · nhạc vào từ giây ${Math.round(batDau)} · dùng được ${keoDai}s`);
  }

  const moi = { ...cu, nhomMacDinh: cu.nhomMacDinh || "chung", bai };
  await writeFile(path.join(THU_MUC, "music.json"), JSON.stringify(moi, null, 2) + "\n", "utf8");
  console.log(`\nĐã cập nhật music.json (${bai.length} bài). Nhớ gán "nhom" cho bài mới nếu cần.`);
}

async function thoiLuong(file) {
  const { stdout } = await chay("ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]);
  return parseFloat(stdout.trim());
}

// Đo RMS theo từng giây, lấy trung vị làm mốc, rồi tìm giây đầu tiên đạt trong
// khoảng 6 dB so với mốc và giữ được ít nhất 3 giây liên tiếp.
async function doDiemNhacVao(file) {
  const { stderr } = await chay("ffmpeg", [
    "-hide_banner", "-nostats", "-i", file,
    "-af", "asetnsamples=n=48000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
    "-f", "null", "-",
  ], { maxBuffer: 32 * 1024 * 1024 }).catch((e) => ({ stdout: e.stdout || "", stderr: e.stderr || "" }));

  const { stdout } = await chay("ffmpeg", [
    "-hide_banner", "-nostats", "-i", file,
    "-af", "asetnsamples=n=48000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
    "-f", "null", "-",
  ], { maxBuffer: 32 * 1024 * 1024 }).catch(() => ({ stdout: "" }));

  const nguon = stdout || stderr || "";
  const gt = [...nguon.matchAll(/RMS_level=(-?\d+\.?\d*)/g)].map((m) => parseFloat(m[1])).filter((v) => v > -200);
  if (gt.length < 5) return 0;
  const sap = [...gt].sort((a, b) => a - b);
  const trungVi = sap[Math.floor(sap.length / 2)];
  const nguong = trungVi - 6;
  for (let i = 0; i < gt.length; i++) {
    if (gt.slice(i, i + 3).every((v) => v >= nguong)) return i;
  }
  return 0;
}

main().catch((e) => { console.error("LỖI:", e.message); process.exit(1); });
