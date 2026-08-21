// ============================================================================
// TIỆN ÍCH — TRÍCH XUẤT 115 MỤC (10 CHỈ SỐ BÁO CÁO) TỪ THƯ VIỆN GEIN
// VÀO BẢNG RIÊNG CỦA TIARA EDU: "0b · Trích xuất Thần số học GEIN"
//
// Vì sao có bảng này: "Thư viện Thần số học GEIN" là dữ liệu DÙNG CHUNG ở cấp
// workspace (228 mục, nhiều chỉ số không dùng cho báo cáo, để dự án khác dùng
// lại). Nếu Kế hoạch tuần đọc thẳng từ đó thì không kiểm soát được — không biết
// mục nào đã duyệt, mục nào khớp mục tiêu nào. Bảng 0b là bản trích lọc RIÊNG
// cho Tiara Edu, chỉ giữ 115 mục thuộc đúng 10 chỉ số báo cáo, và có thêm cột
// "Mục tiêu phù hợp" để Âu Dương duyệt tay trước khi đưa vào Kho chủ đề (bảng 0).
//
// CHẠY LẠI ĐƯỢC — khớp trùng theo tiêu đề, không sinh bản sao.
//
//   node scripts/tien-ich/trich-xuat-tsh.mjs
//   DRY_RUN=1 node scripts/tien-ich/trich-xuat-tsh.mjs   ← xem trước, không ghi
// ============================================================================
import { readFile } from "node:fs/promises";
import path from "node:path";
import { optionalEnv, DRY_RUN } from "../lib/cau-hinh.mjs";
import { docTatCa, taoTrang, propTitle, propText, propSelect, layTitle } from "../lib/notion.mjs";

const DS_TRICH_XUAT = optionalEnv(
  "NOTION_DS_TRICH_XUAT_TSH",
  "22a9af42-8a2d-4f4b-a5d4-f0c0739c4c3a"
);

async function main() {
  const tep = path.join(process.cwd(), "chat-lieu", "than-so-hoc-gein.json");
  const duLieu = JSON.parse(await readFile(tep, "utf8"));
  const chinhThuc = duLieu.filter((x) => x.trongBaoCao);
  console.log(`Đọc ${duLieu.length} mục, lọc còn ${chinhThuc.length} mục thuộc 10 chỉ số báo cáo.`);

  console.log("Đọc những mục đã có trong bảng 0b để khỏi tạo trùng...");
  let daCo = new Set();
  try {
    const rows = await docTatCa(DS_TRICH_XUAT);
    daCo = new Set(rows.map((r) => layTitle(r.properties["Chỉ số & Con số"]).trim()));
    console.log(`   -> bảng 0b đang có ${daCo.size} mục`);
  } catch (err) {
    console.error(`Không đọc được bảng 0b: ${err.message}`);
    console.error(`Kiểm tra: bảng "0b · Trích xuất Thần số học GEIN" đã chia sẻ cho integration chưa? (⋯ → Connections)`);
    process.exit(1);
  }

  let moi = 0, boQua = 0, hong = 0;
  for (const x of chinhThuc) {
    if (daCo.has(x.tieuDe.trim())) { boQua++; continue; }
    try {
      await taoTrang({
        dataSourceId: DS_TRICH_XUAT,
        properties: {
          "Chỉ số & Con số": propTitle(x.tieuDe),
          "Chỉ số": propSelect(x.chiSo),
          "Con số": propSelect(x.conSo),
          "3 từ khoá": propText(x.tuKhoa),
          "Năng lượng CHUẨN": propText(x.chuan),
          "Năng lượng NGƯỢC": propText(x.nguoc),
          "Năng lượng QUÁ": propText(x.qua),
          "Năng lực": propText(x.nangLuc),
          "Thách thức riêng": propText(x.thachThuc),
          "Bài học riêng": propText(x.baiHoc),
          "Môi trường phù hợp": propText(x.moiTruong),
          "Câu nói": propText(x.cauNoi),
          // "Mục tiêu phù hợp" cố tình để trống — Âu Dương duyệt tay.
        },
      });
      console.log(`   ✓ ${x.tieuDe}`);
      moi++;
    } catch (err) {
      console.error(`   ✗ ${x.tieuDe}: ${err.message}`);
      hong++;
    }
  }

  console.log(`\nXong. Tạo mới ${moi} · bỏ qua ${boQua} (đã có) · hỏng ${hong}.`);
  if (hong > 0) process.exit(1);
}

main().catch((e) => { console.error("LỖI:", e.message); process.exit(1); });
