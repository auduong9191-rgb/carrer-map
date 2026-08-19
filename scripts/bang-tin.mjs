// ============================================================================
// BẢNG TIN HÔM NAY + KIỂM TRA SỨC KHOẺ
//
// Chạy hai lần mỗi ngày:
//   - 06:30 → gửi bảng tin mới và ghim (chế độ "moi")
//   - 21:45 → cập nhật lần cuối và gửi tổng kết có tiếng (chế độ "tongket")
// Ngoài ra agent Đăng tự gọi cập nhật sau mỗi lần đăng.
//
// Đây là thứ trả lời câu "tôi không biết bài có lên hay không" — trước đây bài
// lặng lẽ biến mất là trạng thái mặc định của hệ thống.
// ============================================================================
import { readFile, writeFile } from "node:fs/promises";
import { DS, C, TT, KHUNG_GIO, nowVietnam, isoDateVietnam, optionalEnv } from "./lib/cau-hinh.mjs";
import { docTatCa, layTitle, layText, laySelect, layDate, layUrl } from "./lib/notion.mjs";
import { guiTin, suaTin, ghimTin, dungBangTinHomNay } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

const FILE_ID = "/tmp/tiara-bangtin-id.json";

async function main() {
  const cheDo = optionalEnv("BANG_TIN_MODE", "capnhat"); // moi | capnhat | tongket
  const gio = nowVietnam();
  const homNay = isoDateVietnam(gio);

  const dong = await dungDuLieu(homNay, gio);
  const text = dungBangTinHomNay(homNay, dong);

  if (cheDo === "moi") {
    const id = await guiTin(text, { imLang: true });
    if (id) {
      await ghimTin(id);
      await writeFile(FILE_ID, JSON.stringify({ ngay: homNay, id }));
    }
  } else {
    const id = await docId(homNay);
    if (id) await suaTin(id, text);
    else await guiTin(text, { imLang: cheDo !== "tongket" });
  }

  if (cheDo === "tongket") {
    const len = dong.filter((d) => d.trangThai === "daDang").length;
    const lo = dong.filter((d) => d.trangThai === "biLo");
    let tin = `🌙 <b>Tổng kết ${homNay}</b> — ${len}/${dong.length} lên sóng`;
    if (lo.length) tin += `\n❌ Lỡ ${lo.length} khung: ${lo.map((d) => d.gio).join(", ")}`;
    await guiTin(tin);
  }

  // ---- Kiểm tra sức khoẻ ----
  await kiemSucKhoe(homNay, dong);
}

async function dungDuLieu(homNay, gio) {
  const phutHienTai = gio.getUTCHours() * 60 + gio.getUTCMinutes();
  const rows = [
    ...(await docAnToan(DS.noiDung, homNay)),
    ...(await docAnToan(DS.luuTru, homNay)),
  ];
  const theoGio = {};
  for (const r of rows) {
    const g = laySelect(r.properties[C.gioDang]);
    if (g) theoGio[g] = r;
  }

  return KHUNG_GIO.map((g) => {
    const r = theoGio[g];
    const [h, m] = g.split(":").map(Number);
    const daQua = phutHienTai > h * 60 + m + 20;
    if (!r) return { gio: g, trangThai: "khongCo", tieuDe: "không có bài", dinhDang: "" };
    const tt = laySelect(r.properties[C.trangThai]);
    const chung = {
      gio: g,
      tieuDe: layTitle(r.properties[C.tieuDe]),
      dinhDang: laySelect(r.properties[C.dinhDang]),
      link: layUrl(r.properties[C.linkBai]),
    };
    if (tt === TT.daDang) return { ...chung, trangThai: "daDang" };
    if (tt === TT.dangDang) return { ...chung, trangThai: "dangDang", ghiChu: "đang đăng" };
    if (tt === TT.daDuyet) return daQua
      ? { ...chung, trangThai: "biLo", ghiChu: "đã duyệt nhưng chưa lên — kiểm tra Actions" }
      : { ...chung, trangThai: "choGio", ghiChu: "đã duyệt, chờ giờ" };
    if (daQua) return { ...chung, trangThai: "biLo", ghiChu: `bỏ lỡ (${tt})` };
    const conLai = Math.round((h * 60 + m - phutHienTai) / 60);
    return { ...chung, trangThai: "chuaDuyet", ghiChu: `chưa duyệt, còn ${conLai} tiếng` };
  });
}

async function docAnToan(ds, ngay) {
  if (!ds) return [];
  try {
    return await docTatCa(ds, { filter: { property: C.ngayDang, date: { equals: ngay } } });
  } catch { return []; }
}

async function docId(ngay) {
  try {
    const d = JSON.parse(await readFile(FILE_ID, "utf8"));
    return d.ngay === ngay ? d.id : null;
  } catch { return null; }
}

async function kiemSucKhoe(homNay, dong) {
  const lo = dong.filter((d) => d.trangThai === "biLo");
  if (lo.length) {
    ghiCanhBao({
      muc: "nang", nguon: "Kiểm tra sức khoẻ",
      viec: `${lo.length} khung giờ bị lỡ hôm nay`,
      chiTiet: lo.map((d) => `${d.gio}: ${d.ghiChu}`).join(" · "),
    });
  }
  const trong = dong.filter((d) => d.trangThai === "khongCo");
  if (trong.length >= 3) {
    ghiCanhBao({
      muc: "nang", nguon: "Kiểm tra sức khoẻ",
      viec: `${trong.length}/5 khung giờ hôm nay không có bài`,
      chiTiet: "Kế hoạch tuần hoặc agent Nội dung có thể đã không chạy.",
    });
  }
  // Ngày mai đã có nội dung chưa?
  const mai = isoDateVietnam(new Date(nowVietnam().getTime() + 86400000));
  const rowsMai = await docAnToan(DS.noiDung, mai);
  if (rowsMai.length === 0) {
    ghiCanhBao({
      muc: "vua", nguon: "Kiểm tra sức khoẻ",
      viec: `Ngày mai (${mai}) chưa có nội dung nào`,
      chiTiet: "Agent Nội dung chạy 09:00. Nếu quá giờ đó mà vẫn trống thì nó đã hỏng.",
    });
  }
}

chay("Bảng tin", main);
