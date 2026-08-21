// ============================================================================
// TIỆN ÍCH — TRÍCH 115 MỤC (10 CHỈ SỐ BÁO CÁO) SANG BẢNG RIÊNG CỦA TIARA EDU
//            "0b · Trích xuất Thần số học GEIN"
//
// VÌ SAO CÓ BẢNG NÀY
// "Thư viện Thần số học GEIN" là dữ liệu DÙNG CHUNG ở cấp workspace — 228 mục,
// 21 chỉ số, để dành cho cả dự án sau. Nếu Kế hoạch tuần đọc thẳng từ đó thì
// không kiểm soát được: không biết mục nào đã duyệt, mục nào hợp mục tiêu nào.
// Bảng 0b là bản trích RIÊNG cho Tiara Edu — chỉ 115 mục thuộc đúng 10 chỉ số
// báo cáo, kèm cột "Mục tiêu phù hợp" để Âu Dương duyệt tay trước khi đưa sang
// bảng 0 · Kho chủ đề.
//
// NGUYÊN VĂN NẰM Ở THÂN TRANG, KHÔNG PHẢI Ở CỘT.
// Đã đo dữ liệu thật: 115/115 mục có nguyên văn (dài nhất 63.255 ký tự), còn
// các trường chi tiết như "Năng lượng CHUẨN" chỉ 3/115 mục có. Nhét văn bản dài
// vào cột thuộc tính vừa bị cắt ở 2.000 ký tự vừa không đọc nổi — nên nguyên văn
// đi vào thân trang, cột chỉ giữ thứ để lọc và duyệt.
//
// CHẠY LẠI ĐƯỢC — khớp trùng theo tiêu đề, chạy mấy lần cũng không sinh bản sao.
//
//   node scripts/tien-ich/trich-xuat-tsh.mjs
//   DRY_RUN=1 node scripts/tien-ich/trich-xuat-tsh.mjs   ← xem trước, không ghi
// ============================================================================
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireEnv, DS, DRY_RUN } from "../lib/cau-hinh.mjs";
import { docTatCa, taoTrang, propTitle, propSelect, propNumber, layTitle, NOTION_VERSION } from "../lib/notion.mjs";

const DS_TRICH_XUAT = DS.trichXuatTSH;

// Notion chặn 2.000 ký tự mỗi rich_text và 100 khối mỗi lần gọi.
const MOI_KHOI = 1900;
const KHOI_MOI_LUOT = 90;

function thanhKhoi(vanBan) {
  const khoi = [];
  for (const doan of String(vanBan || "").split("\n")) {
    const t = doan.trim();
    if (!t) continue;
    for (let i = 0; i < t.length; i += MOI_KHOI) {
      khoi.push({
        object: "block",
        type: "paragraph",
        paragraph: { rich_text: [{ type: "text", text: { content: t.slice(i, i + MOI_KHOI) } }] },
      });
    }
  }
  return khoi;
}

async function themKhoi(pageId, khoi) {
  const token = requireEnv("NOTION_TOKEN");
  for (let i = 0; i < khoi.length; i += KHOI_MOI_LUOT) {
    const res = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ children: khoi.slice(i, i + KHOI_MOI_LUOT) }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Thêm nội dung lỗi HTTP ${res.status}: ${t.slice(0, 300)}`);
    }
  }
}

async function main() {
  const tep = path.join(process.cwd(), "chat-lieu", "than-so-hoc-gein.json");
  const duLieu = JSON.parse(await readFile(tep, "utf8"));
  const chinhThuc = duLieu.filter((x) => x.trongBaoCao);
  console.log(`Đọc ${duLieu.length} mục, lọc còn ${chinhThuc.length} mục thuộc 10 chỉ số báo cáo.`);

  if (chinhThuc.length === 0) {
    throw new Error("Lọc ra 0 mục — kiểm tra lại trường trongBaoCao trong than-so-hoc-gein.json.");
  }

  console.log("Đọc những mục đã có trong bảng 0b để khỏi tạo trùng...");
  let daCo = new Set();
  try {
    const rows = await docTatCa(DS_TRICH_XUAT);
    daCo = new Set(rows.map((r) => layTitle(r.properties["Chỉ số & Con số"]).trim()));
    console.log(`   -> bảng 0b đang có ${daCo.size} mục`);
  } catch (err) {
    console.error(`Không đọc được bảng 0b: ${err.message}`);
    console.error(`Kiểm tra: bảng "0b · Trích xuất Thần số học GEIN" đã chia sẻ cho integration chưa? (⋯ → Kết nối)`);
    process.exit(1);
  }

  let moi = 0, boQua = 0, hong = 0;
  for (const x of chinhThuc) {
    if (daCo.has(x.tieuDe.trim())) { boQua++; continue; }
    try {
      const trang = await taoTrang({
        dataSourceId: DS_TRICH_XUAT,
        properties: {
          "Chỉ số & Con số": propTitle(x.tieuDe),
          "Chỉ số": propSelect(x.chiSo),
          "Con số": propSelect(x.conSo),
          "Số ký tự": propNumber((x.toanVan || "").length),
          // "Mục tiêu phù hợp" cố tình để trống — Âu Dương duyệt tay.
        },
      });
      const khoi = thanhKhoi(x.toanVan);
      if (DRY_RUN) {
        console.log(`   [DRY_RUN] ${x.tieuDe.padEnd(26)} ${(x.toanVan || "").length.toLocaleString()} ký tự · ${khoi.length} khối`);
      } else {
        await themKhoi(trang.id, khoi);
        console.log(`   ✓ ${x.tieuDe.padEnd(26)} ${(x.toanVan || "").length.toLocaleString()} ký tự · ${khoi.length} khối`);
      }
      moi++;
    } catch (err) {
      console.error(`   ✗ ${x.tieuDe}: ${err.message}`);
      hong++;
    }
  }

  console.log(`\nXong. Tạo mới ${moi} · bỏ qua ${boQua} (đã có) · hỏng ${hong}.`);

  // Không ghi được mục nào mà bảng cũng đang rỗng => hỏng thật, đừng báo xanh.
  if (moi === 0 && boQua === 0) {
    throw new Error("Không tạo được mục nào. Xem lỗi ở trên.");
  }
  if (hong > 0) process.exit(1);
}

main().catch((e) => { console.error("LỖI:", e.message); process.exit(1); });
