// ============================================================================
// VĂN PHONG — cắt writing-style.md theo khối.
//
// LỖI A-4 ĐÃ SỬA: bản cũ đọc NGUYÊN file writing-style.md rồi nhét trọn vào
// prompt. File 18/8 đã chia sẵn thành khối và ghi rõ ngay dòng 5: "Một bài KHÔNG
// BAO GIỜ nhận cả file. Nạp cả file là quay lại đúng cái bệnh bản cũ mắc phải."
//
// Nạp cả file gây hai chuyện: bài nhận 6 mục tiêu mâu thuẫn nhau cùng lúc (vừa
// "CTA bán rõ ràng" vừa "không CTA bán", vừa xưng cô–con vừa xưng mình–bạn), và
// prompt phình ~26.000 ký tự nên rất dễ chạm trần token.
//
// Sau khi cắt: mỗi bài chỉ nhận Khối chung + đúng khối mục tiêu + đúng khối góc
// nhìn. Prompt ngắn đi khoảng 3–5 lần.
// ============================================================================
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TAM_GOC_NHIN } from "./cau-hinh.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DUONG_DAN = path.join(__dirname, "..", "writing-style.md");

let _toanBo = null;
async function docFile() {
  if (_toanBo === null) _toanBo = await readFile(DUONG_DAN, "utf8");
  return _toanBo;
}

// Cắt phần nằm giữa <!-- NHÃN --> và <!-- HẾT NHÃN -->, hoặc tới nhãn kế tiếp.
function catKhoi(noiDung, moDau) {
  const i = noiDung.indexOf(`<!-- ${moDau}`);
  if (i === -1) return null;
  const batDau = noiDung.indexOf("\n", i) + 1;
  const ketThuc = noiDung.indexOf("<!-- HẾT", batDau);
  if (ketThuc === -1) {
    const nhanSau = noiDung.indexOf("<!--", batDau);
    return noiDung.slice(batDau, nhanSau === -1 ? undefined : nhanSau).trim();
  }
  return noiDung.slice(batDau, ketThuc).trim();
}

export async function khoiChung() {
  const nd = await docFile();
  const k = catKhoi(nd, "KHỐI CHUNG");
  if (!k) throw new Error("writing-style.md thiếu <!-- KHỐI CHUNG --> — không viết bài được.");
  return k;
}

export async function khoiMucTieu(soMucTieu) {
  const nd = await docFile();
  const k = catKhoi(nd, `KHỐI MỤC TIÊU ${soMucTieu}`);
  if (!k) throw new Error(`writing-style.md thiếu <!-- KHỐI MỤC TIÊU ${soMucTieu} -->`);
  return k;
}

// Bảng 8 góc nhìn nằm chung một khối — cắt đúng dòng của góc đang dùng thay vì
// đưa cả bảng, để bài không bị phân tâm sang 7 góc còn lại.
export async function khoiGocNhin(tenGocNhin) {
  const nd = await docFile();
  const bang = catKhoi(nd, "KHỐI GÓC NHÌN");
  if (!bang) return "";
  const dong = bang.split("\n").find((d) => d.includes(`**${tenGocNhin}**`));
  if (!dong) return "";
  const o = dong.split("|").map((s) => s.trim()).filter(Boolean);
  return `Góc nhìn của bài này: **${tenGocNhin}**\n- Việc cần làm với chất liệu: ${o[1] || ""}\n- Câu hỏi bài phải trả lời: ${o[2] || ""}`;
}

// Ghép đúng ba phần cho một bài. KHÔNG bao giờ trả về cả file.
export async function vanPhongChoBai({ mucTieu, gocNhin }) {
  const [chung, mt, gn] = await Promise.all([
    khoiChung(),
    khoiMucTieu(mucTieu),
    khoiGocNhin(gocNhin),
  ]);
  return `${chung}\n\n---\n\n${mt}\n\n---\n\n${gn}`;
}

export function gocNhinHopLe(g) {
  return TAM_GOC_NHIN.includes(g);
}
