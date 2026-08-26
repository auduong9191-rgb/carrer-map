// ============================================================================
// NOTION — chỉ gọi API thô, không có logic nghiệp vụ.
// ============================================================================
import { requireEnv, DRY_RUN } from "./cau-hinh.mjs";

export const NOTION_VERSION = "2025-09-03";

function headers() {
  return {
    Authorization: `Bearer ${requireEnv("NOTION_TOKEN")}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };
}

export async function expectOk(res, nhan) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${nhan} lỗi (HTTP ${res.status}): ${JSON.stringify(data).slice(0, 800)}`);
  }
  return data;
}

async function queryMotTrang(dataSourceId, body) {
  const res = await fetch(`https://api.notion.com/v1/data_sources/${dataSourceId}/query`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body || {}),
  });
  return expectOk(res, `Notion query ${dataSourceId}`);
}

// LỖI A-2 ĐÃ SỬA: mọi chỗ đọc Notion đều đi qua hàm này, tự lặp hết các trang.
// Trước đây research-listen và weekly-plan dùng page_size:100 không phân trang —
// ngân hàng chất liệu vượt 100 dòng là đọc thiếu mà không báo gì.
export async function docTatCa(dataSourceId, body = {}, { maxTrang = 50 } = {}) {
  if (!dataSourceId) throw new Error("docTatCa: thiếu data source id");
  let ketQua = [];
  let cursor;
  for (let i = 0; i < maxTrang; i++) {
    const data = await queryMotTrang(dataSourceId, {
      page_size: 100,
      ...body,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    ketQua = ketQua.concat(data.results || []);
    if (!data.has_more) return ketQua;
    cursor = data.next_cursor;
  }
  throw new Error(
    `docTatCa dừng ở ${maxTrang} trang / ${ketQua.length} dòng — nhiều bất thường, kiểm tra lại bộ lọc.`
  );
}

// Đọc toàn văn THÂN TRANG (không phải property) — dùng cho các kho mà nội dung nằm
// trong nội dung trang thay vì cột rich_text (kho thần số học Career Map for Teen
// và thư viện GEIN gốc). Chỉ lấy văn bản (rich_text) của các khối cấp 1, đủ dùng vì
// các trang này không lồng khối con.
export async function docNoiDungTrang(pageId) {
  const doan = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const res = await fetch(
      `https://api.notion.com/v1/blocks/${pageId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`,
      { method: "GET", headers: headers() }
    );
    const data = await expectOk(res, `Notion đọc nội dung trang ${pageId}`);
    for (const b of data.results || []) {
      const rt = b?.[b.type]?.rich_text;
      if (Array.isArray(rt) && rt.length) doan.push(rt.map((t) => t.plain_text).join(""));
    }
    if (!data.has_more) break;
    cursor = data.next_cursor;
  }
  return doan.filter(Boolean).join("\n");
}

export async function taoTrang({ dataSourceId, properties, icon }) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ tạo trang Notion: ${JSON.stringify(properties).slice(0, 300)}`);
    return { id: "dry-run-" + Math.random().toString(36).slice(2, 10) };
  }
  const res = await fetch(`https://api.notion.com/v1/pages`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      parent: { type: "data_source_id", data_source_id: dataSourceId },
      properties,
      ...(icon ? { icon } : {}),
    }),
  });
  return expectOk(res, "Notion tạo trang");
}

export async function capNhatTrang(pageId, properties) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ cập nhật ${pageId}: ${JSON.stringify(properties).slice(0, 300)}`);
    return { id: pageId };
  }
  const res = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
    method: "PATCH",
    headers: headers(),
    body: JSON.stringify({ properties }),
  });
  return expectOk(res, `Notion cập nhật ${pageId}`);
}

// Chuyển trang sang bảng khác. Notion giữ NGUYÊN page id — không mất liên kết.
// LƯU Ý: cột nào không tồn tại ở bảng đích sẽ mất dữ liệu. Xem cau-hinh.mjs mục C.
export async function chuyenTrang(pageId, dataSourceIdDich) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ chuyển ${pageId} sang bảng ${dataSourceIdDich}`);
    return { id: pageId };
  }
  const res = await fetch(`https://api.notion.com/v1/pages/${pageId}/move`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ parent: { type: "data_source_id", data_source_id: dataSourceIdDich } }),
  });
  return expectOk(res, `Notion chuyển trang ${pageId}`);
}

export async function taoTrangCoNoiDung({ parentPageId, title, blocks }) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ tạo trang báo cáo "${title}" (${blocks.length} khối)`);
    return { id: "dry-run-report" };
  }
  const res = await fetch(`https://api.notion.com/v1/pages`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      parent: { type: "page_id", page_id: parentPageId },
      properties: { title: propTitle(title) },
      children: blocks.map(toBlock),
    }),
  });
  return expectOk(res, "Notion tạo trang báo cáo");
}

function toBlock(b) {
  const rt = (t) => [{ type: "text", text: { content: String(t || "").slice(0, 1900) } }];
  switch (b.type) {
    case "divider":
      return { object: "block", type: "divider", divider: {} };
    case "heading_2":
      return { object: "block", type: "heading_2", heading_2: { rich_text: rt(b.text) } };
    case "callout":
      return {
        object: "block", type: "callout",
        callout: { rich_text: rt(b.text), icon: { type: "emoji", emoji: b.icon || "⚠️" } },
      };
    case "bulleted_list_item":
      return { object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: rt(b.text) } };
    default:
      return { object: "block", type: "paragraph", paragraph: { rich_text: rt(b.text) } };
  }
}

// ==================== DỰNG GIÁ TRỊ THUỘC TÍNH ====================
export const propTitle = (t) => ({ title: [{ type: "text", text: { content: String(t || "").slice(0, 1900) } }] });
export const propSelect = (name) => (name ? { select: { name: String(name) } } : { select: null });
export const propNumber = (n) => ({ number: typeof n === "number" && Number.isFinite(n) ? n : null });
export const propUrl = (u) => ({ url: u || null });
export const propDate = (iso) => ({ date: iso ? { start: iso } : null });

// Notion giới hạn 2000 ký tự mỗi object rich_text — chia nhỏ thay vì cắt cụt.
export function propText(text, { toiDa = 20000 } = {}) {
  const full = String(text || "").slice(0, toiDa);
  const CHUNK = 1900;
  const parts = [];
  for (let i = 0; i < full.length; i += CHUNK) parts.push(full.slice(i, i + CHUNK));
  if (parts.length === 0) parts.push("");
  return { rich_text: parts.map((c) => ({ type: "text", text: { content: c } })) };
}

// ==================== ĐỌC GIÁ TRỊ THUỘC TÍNH ====================
export const layTitle = (p) => (p?.title || []).map((t) => t.plain_text).join("") || "";
export const layText = (p) => (p?.rich_text || []).map((t) => t.plain_text).join("") || "";
export const laySelect = (p) => p?.select?.name || "";
export const layNumber = (p) => (typeof p?.number === "number" ? p.number : 0);
export const layUrl = (p) => p?.url || "";
export const layDate = (p) => p?.date?.start || "";

// "Chất liệu nguồn" lưu kèm hậu tố "[ids:a,b,c]" để đối chiếu ngược về kho chủ đề.
export function tachIds(text) {
  const m = String(text || "").match(/\[ids:([^\]]*)\]/);
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
}
export function gomIds(titles, ids) {
  return `${titles.filter(Boolean).join(" | ")}\n[ids:${ids.filter(Boolean).join(",")}]`;
}
