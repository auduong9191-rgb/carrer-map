// ============================================================================
// ĐƯỜNG CHUYỂN TIẾP ĐẾM CLICK
//
// Link trong bình luận đầu trỏ về đây: .../r/<mã bài> → đếm → đá sang trang quiz.
//
// Vì sao cần: khi link chuyển xuống bình luận, Facebook KHÔNG còn đếm được click
// (post_clicks chỉ tính click trong bài). Đây là cách đo lại mà KHÔNG phải sửa
// một dòng nào trong landing page.
// ============================================================================
const NOTION = process.env.NOTION_TOKEN;
const DS_LUU_TRU = process.env.NOTION_DS_LUU_TRU;
const LINK_QUIZ = process.env.LINK_QUIZ || "https://landing-page-psi-two-92.vercel.app/quiz";

export default async function handler(req, res) {
  const { ma } = req.query;

  const dich = new URL(LINK_QUIZ);
  dich.searchParams.set("utm_source", "facebook");
  dich.searchParams.set("utm_medium", "comment");
  dich.searchParams.set("utm_content", String(ma || ""));

  // Đá đi TRƯỚC, đếm sau — người dùng không phải chờ Notion.
  res.writeHead(302, { Location: dich.toString(), "Cache-Control": "no-store" });
  res.end();

  try { await demClick(String(ma || "")); } catch (e) { console.error(e); }
}

async function demClick(ma) {
  if (!NOTION || !DS_LUU_TRU || !ma) return;
  const hdr = {
    Authorization: `Bearer ${NOTION}`,
    "Notion-Version": "2025-09-03",
    "Content-Type": "application/json",
  };
  // Mã là 12 ký tự đầu của page id (bỏ dấu gạch) — tìm dòng khớp.
  const r = await fetch(`https://api.notion.com/v1/data_sources/${DS_LUU_TRU}/query`, {
    method: "POST", headers: hdr,
    body: JSON.stringify({ page_size: 100, sorts: [{ property: "Ngày đăng", direction: "descending" }] }),
  });
  if (!r.ok) return;
  const rows = (await r.json()).results || [];
  const dong = rows.find((x) => x.id.replace(/-/g, "").startsWith(ma));
  if (!dong) return;
  const hienTai = dong.properties?.["Click quiz"]?.number || 0;
  await fetch(`https://api.notion.com/v1/pages/${dong.id}`, {
    method: "PATCH", headers: hdr,
    body: JSON.stringify({ properties: { "Click quiz": { number: hienTai + 1 } } }),
  });
}
