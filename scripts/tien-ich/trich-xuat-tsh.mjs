// ============================================================================
// TIỆN ÍCH — TRÍCH 115 MỤC (10 CHỈ SỐ BÁO CÁO) SANG BẢNG RIÊNG CỦA TIARA EDU
//            "0b · Trích xuất Thần số học GEIN"
//
// VÌ SAO CÓ BẢNG NÀY
// "Thư viện Thần số học GEIN" là dữ liệu DÙNG CHUNG ở cấp workspace — 228 mục,
// 21 chỉ số, để dành cho cả dự án sau. Cho Kế hoạch tuần đọc thẳng từ đó thì
// không kiểm soát được dùng cái gì. Bảng 0b là bản trích RIÊNG cho Tiara Edu —
// chỉ 115 mục thuộc đúng 10 chỉ số báo cáo chính thức.
//
// KHÔNG GÁN TUYẾN NỘI DUNG TỪNG DÒNG.
// Theo quyết định 18/8 "Clip = thần số học", toàn bộ chất liệu ở bảng này mặc
// định phục vụ tuyến "Nhận diện bản thân". Không có cột nào bắt người ngồi phân
// loại 115 dòng. Định hướng từng tuần đặt ở bảng "Cấu hình nội dung tuần",
// một dòng cho cả tuần — đó mới là chỗ Âu Dương điều khiển.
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

// LỖI BÓC TÁCH ĐÃ BIẾT (phát hiện 21/8)
// "Trưởng thành 33" là mục CUỐI CÙNG (228/228) trong bản bóc tách, nên nó hứng
// trọn phần đuôi tài liệu: hết câu "...bảo vệ môi trường hay chính trị." là sang
// thẳng "CHƯƠNG 5: BỘ SỐ" rồi nuốt luôn 62.500 ký tự thuộc chủ đề khác — bộ số
// 1-4-7, kịch bản tư vấn, tới cả mục "Đánh giá và cải tiến".
// Phần bị nuốt LÀ CHẤT LIỆU TỐT nhưng nằm sai chỗ. Cần tách thành mục riêng.
const CAT_TAI = [{ tieuDe: "Trưởng thành 33", catTruoc: "CHƯƠNG 5" }];

function catPhanNhiem(x) {
  const luat = CAT_TAI.find((c) => c.tieuDe === x.tieuDe);
  if (!luat) return x;
  const i = String(x.toanVan || "").indexOf(luat.catTruoc);
  if (i < 0) return x;
  const cu = x.toanVan.length;
  const moi = x.toanVan.slice(0, i).trim();
  console.log(`   ! Cắt phần nhiễm ở "${x.tieuDe}": ${cu.toLocaleString()} -> ${moi.toLocaleString()} ký tự`);
  return { ...x, toanVan: moi };
}

async function main() {
  const tep = path.join(process.cwd(), "chat-lieu", "than-so-hoc-gein.json");
  const duLieu = JSON.parse(await readFile(tep, "utf8"));
  const chinhThuc = duLieu.filter((x) => x.trongBaoCao).map(catPhanNhiem);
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
