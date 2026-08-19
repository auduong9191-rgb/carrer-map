// ============================================================================
// TIỆN ÍCH — NẠP THƯ VIỆN THẦN SỐ HỌC GEIN VÀO NOTION
//
// Đọc chat-lieu/than-so-hoc-gein.json (bản trích từ tài liệu gốc "Thiết kế Bản đồ
// thành công" của GEIN) rồi tạo từng trang trong bảng Thư viện Thần số học.
//
// Bảng này ĐỘC LẬP với Tiara Edu — nằm ở cấp workspace, không nằm trong trang
// "nội dung content định hướng cho con". Dự án khác dùng lại được nguyên vẹn.
//
// CHẠY LẠI ĐƯỢC. Trước khi tạo, nó đọc những trang đã có và bỏ qua mục trùng
// (khớp theo tiêu đề "Chỉ số Con số"). Chạy 5 lần cũng không sinh bản sao.
//
//   node scripts/tien-ich/nap-thu-vien-tsh.mjs
//   DRY_RUN=1 node scripts/tien-ich/nap-thu-vien-tsh.mjs   ← xem trước, không ghi
// ============================================================================
import { readFile } from "node:fs/promises";
import path from "node:path";
import { optionalEnv, requireEnv, DRY_RUN } from "../lib/cau-hinh.mjs";
import { docTatCa, taoTrang, propTitle, propText, propSelect, propNumber, layTitle } from "../lib/notion.mjs";

const DS_THU_VIEN = optionalEnv("NOTION_DS_THU_VIEN_TSH", "9c3f49fb-4690-45bf-a8e6-ecb6b6389361");
const NOTION_VERSION = "2025-09-03";

// Notion chặn 2000 ký tự mỗi rich_text và 100 khối mỗi lần gọi. Mục dài nhất
// tới 63.000 ký tự nên phải chia khối và ghi phần dư thành nhiều lượt.
const MOI_KHOI = 1900;
const KHOI_MOI_LUOT = 90;

function thanhKhoi(vanBan) {
  const khoi = [];
  for (const doan of String(vanBan || "").split("\n")) {
    const t = doan.trim();
    if (!t) continue;
    for (let i = 0; i < t.length; i += MOI_KHOI) {
      khoi.push({
        object: "block", type: "paragraph",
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
  console.log(`Đọc ${duLieu.length} mục từ ${tep}`);

  console.log("Đọc những mục đã có trong bảng để khỏi tạo trùng...");
  let daCo = new Set();
  try {
    const rows = await docTatCa(DS_THU_VIEN);
    daCo = new Set(rows.map((r) => layTitle(r.properties["Chỉ số & Con số"]).trim()));
    console.log(`   -> bảng đang có ${daCo.size} mục`);
  } catch (err) {
    console.error(`Không đọc được bảng Thư viện: ${err.message}`);
    console.error(`Kiểm tra: bảng đã chia sẻ cho integration chưa? (⋯ → Connections)`);
    process.exit(1);
  }

  let moi = 0, boQua = 0, hong = 0;
  for (const x of duLieu) {
    if (daCo.has(x.tieuDe.trim())) { boQua++; continue; }
    try {
      const trang = await taoTrang({
        dataSourceId: DS_THU_VIEN,
        properties: {
          "Chỉ số & Con số": propTitle(x.tieuDe),
          "Chỉ số": propSelect(x.chiSo),
          "Con số": propSelect(x.conSo),
          "Thuộc 10 chỉ số báo cáo": { checkbox: !!x.trongBaoCao },
          "3 từ khoá": propText(x.tuKhoa),
          "Biểu tượng": propText(x.bieuTuong),
          "Năng lượng CHUẨN": propText(x.chuan),
          "Năng lượng NGƯỢC": propText(x.nguoc),
          "Năng lượng QUÁ": propText(x.qua),
          "Năng lực": propText(x.nangLuc),
          "Thách thức riêng": propText(x.thachThuc),
          "Bài học riêng": propText(x.baiHoc),
          "Môi trường phù hợp": propText(x.moiTruong),
          "Câu nói": propText(x.cauNoi),
          "Số ký tự": propNumber(x.toanVan.length),
          "Nguồn": propSelect("GEIN — Bản đồ thành công"),
        },
      });
      const khoi = thanhKhoi(x.toanVan);
      if (DRY_RUN) {
        console.log(`   [DRY_RUN] ${x.tieuDe} — ${khoi.length} khối nội dung`);
      } else {
        await themKhoi(trang.id, khoi);
        console.log(`   ✓ ${x.tieuDe.padEnd(26)} ${x.toanVan.length.toLocaleString()} ký tự · ${khoi.length} khối`);
      }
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
