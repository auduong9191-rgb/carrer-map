// Agent 4/4: WEEKLY-REPORT (chạy 1 lần/tuần, trước khi weekly-plan lên nháp tuần mới)
//
// Việc này làm:
// 1. Lấy toàn bộ bài "Đã đăng" trong 90 ngày gần nhất từ database "Kế hoạch tuần" (phân trang nếu
//    nhiều hơn 100 dòng), lấy số liệu hiệu quả từng bài từ Facebook (reach, lượt click vào link,
//    reactions/comments/shares).
// 2. Tính theo 3 KHUNG THỜI GIAN lồng nhau — Tuần (7 ngày), Tháng (30 ngày), Quý (90 ngày) — để
//    tránh việc chỉ nhìn 1 tuần dẫn đến sai số do mẫu quá nhỏ (1 bài viral bất thường có thể làm
//    lệch hẳn kết luận nếu chỉ xét 1 tuần). Khung Quý càng chạy lâu càng ổn định, và trong ~3 tháng
//    đầu vận hành, khung Quý gần như chính là "toàn bộ dữ liệu từ đầu tới giờ".
// 3. Xếp hạng riêng theo 2 tiêu chí: (a) lượt click vào link — gần với mục tiêu chuyển đổi nhất,
//    (b) bình luận + chia sẻ — phản ánh "được quan tâm nghiêm túc" hơn là chỉ đếm like (vì mục tiêu
//    là chuyển đổi, không phải viral).
// 4. Gộp theo "Loại chất liệu chính" ở cả 3 khung thời gian, để thấy xu hướng ngắn hạn (tuần) có
//    khớp với xu hướng ổn định hơn (tháng/quý) hay không.
// 5. QUAN TRỌNG — ghi ngược "Điểm hiệu quả (click TB)" vào TỪNG chất liệu trong ngân hàng sự thật
//    (dùng khung Quý — khung rộng nhất, ít bị nhiễu bởi mẫu nhỏ nhất, làm cơ sở). Điểm này được
//    weekly-plan đọc lại để ưu tiên khai thác thêm các chất liệu đang chứng minh hiệu quả thật, thay
//    vì chỉ xoay vòng đều theo "Số lần đã dùng" như trước — tức là báo cáo không chỉ để đọc, mà trực
//    tiếp ảnh hưởng đến nội dung tuần sau.
// 6. Ghi toàn bộ thành 1 trang báo cáo dễ đọc trong Notion.
//
// LƯU Ý QUAN TRỌNG: "Lượt click vào link" chỉ là PROXY cho chuyển đổi (đo được ai đã BẤM vào link
// /quiz), KHÔNG phải số liệu "đã làm xong bài test VAKAD" thật sự. Để có số liệu chuyển đổi chính
// xác hơn, cần gắn Google Analytics/Facebook Pixel trên landing page (landing-page-psi-two-92.vercel.app)
// kèm mã theo dõi riêng cho từng bài — đây là việc CHƯA làm ở bản này, có thể nâng cấp sau.

import {
  optionalEnv,
  notionQueryAllPages,
  notionCreatePageWithBlocks,
  notionUpdatePage,
  notionNumberProp,
  parseFactIdsFromSourceField,
  fbGetPostMetrics,
  getTitleText,
  getRichText,
  getSelectName,
  getDateStart,
  getUrl,
  nowVietnam,
  isoDateVietnam,
} from "./lib.mjs";

const NOTION_WEEKLY_DATA_SOURCE_ID = optionalEnv(
  "NOTION_WEEKLY_DATA_SOURCE_ID",
  "da99a41a-e869-4bdd-b53a-d486bf70c76f"
);
const NOTION_FACTS_DATA_SOURCE_ID = optionalEnv(
  "NOTION_FACTS_DATA_SOURCE_ID",
  "3b857548-0c6a-8049-a4ad-000bb01239c3"
);
const NOTION_PARENT_PAGE_ID = optionalEnv(
  "NOTION_PARENT_PAGE_ID",
  "379575480c6a8068a2e3e77b648938c9"
);

// 3 khung thời gian lồng nhau — xem giải thích ở đầu file.
const WINDOWS = [
  { key: "week", label: "Tuần (7 ngày gần nhất)", days: 7 },
  { key: "month", label: "Tháng (30 ngày gần nhất)", days: 30 },
  { key: "quarter", label: "Quý (90 ngày gần nhất)", days: 90 },
];

async function main() {
  const now = nowVietnam();
  const sinceStr = isoDateVietnam(daysAgo(now, 90));
  console.log(`1. Lấy các bài đã đăng từ ${sinceStr} đến nay (khung rộng nhất: 90 ngày)...`);

  const rows = await getPublishedRowsSince(sinceStr);
  console.log(`   -> Tìm thấy ${rows.length} bài đã đăng có FB Post ID trong 90 ngày qua.`);

  if (rows.length === 0) {
    console.log("Chưa có bài nào để báo cáo (chưa có bài 'Đã đăng' với FB Post ID trong 90 ngày qua). Dừng lại.");
    return;
  }

  console.log("2. Lấy số liệu hiệu quả từng bài từ Facebook (chỉ gọi 1 lần/bài, dùng chung cho cả 3 khung)...");
  for (const row of rows) {
    row.metrics = await fbGetPostMetrics(row.fbPostId);
  }

  console.log("3. Tính toán theo từng khung thời gian...");
  const windowData = WINDOWS.map((w) => {
    const cutoff = isoDateVietnam(daysAgo(now, w.days));
    const rowsInWindow = rows.filter((r) => r.ngayDang >= cutoff);
    return {
      ...w,
      rows: rowsInWindow,
      byLinkClicks: [...rowsInWindow].sort((a, b) => b.metrics.linkClicks - a.metrics.linkClicks),
      byRealEngagement: [...rowsInWindow].sort(
        (a, b) => b.metrics.comments + b.metrics.shares - (a.metrics.comments + a.metrics.shares)
      ),
      categoryStats: summarizeByCategory(rowsInWindow),
      totals: sumMetrics(rowsInWindow),
    };
  });

  console.log("4. Tính điểm hiệu quả cho từng chất liệu (dựa trên khung Quý — rộng nhất, ổn định nhất)...");
  const quarterWindow = windowData.find((w) => w.key === "quarter");
  const factScores = computeFactScores(quarterWindow.rows);
  console.log(`   -> Có dữ liệu hiệu quả cho ${factScores.size} chất liệu.`);

  console.log("5. Ghi điểm hiệu quả ngược lại ngân hàng sự thật...");
  let updatedCount = 0;
  for (const [factId, score] of factScores.entries()) {
    try {
      await notionUpdatePage(factId, { "Điểm hiệu quả (click TB)": notionNumberProp(score.avgLinkClicks) });
      updatedCount++;
    } catch (err) {
      console.warn(`   (không ghi được điểm hiệu quả cho chất liệu ${factId}: ${err.message})`);
    }
  }
  console.log(`   -> Đã cập nhật ${updatedCount}/${factScores.size} chất liệu.`);

  console.log("6. Ghi báo cáo vào Notion...");
  const rangeLabel = `${isoDateVietnam(daysAgo(now, 7))} → ${isoDateVietnam(now)}`;
  const blocks = buildReportBlocks({ windowData, factScores });
  await notionCreatePageWithBlocks({
    parentPageId: NOTION_PARENT_PAGE_ID,
    title: `Báo cáo hiệu quả nội dung — cập nhật ${rangeLabel}`,
    blocks,
  });

  console.log(
    "Hoàn tất. Điểm hiệu quả đã được cập nhật vào ngân hàng sự thật — weekly-plan tuần này sẽ tự ưu tiên khai thác thêm các chất liệu đang hiệu quả."
  );
}

function daysAgo(now, days) {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  return d;
}

async function getPublishedRowsSince(sinceStr) {
  const pages = await notionQueryAllPages(NOTION_WEEKLY_DATA_SOURCE_ID, {
    filter: {
      and: [
        { property: "Trạng thái", select: { equals: "Đã đăng" } },
        { property: "Ngày đăng", date: { on_or_after: sinceStr } },
      ],
    },
    page_size: 100,
  });
  const rows = [];
  for (const page of pages) {
    const props = page.properties;
    const fbPostId = getRichText(props["FB Post ID"]);
    if (!fbPostId) continue; // bài cũ trước khi có cột này, hoặc lỗi khi đăng — bỏ qua, không đoán mò
    rows.push({
      pageId: page.id,
      title: getTitleText(props["Tiêu đề"]),
      ngayDang: getDateStart(props["Ngày đăng"]),
      loai: getSelectName(props["Loại"]),
      loaiChatLieu: getSelectName(props["Loại chất liệu chính"]),
      link: getUrl(props["Link bài đăng"]),
      factIds: parseFactIdsFromSourceField(getRichText(props["Chất liệu nguồn"])),
      fbPostId,
    });
  }
  return rows;
}

function sumMetrics(rows) {
  return rows.reduce(
    (acc, r) => ({
      reach: acc.reach + r.metrics.reach,
      linkClicks: acc.linkClicks + r.metrics.linkClicks,
      reactions: acc.reactions + r.metrics.reactions,
      comments: acc.comments + r.metrics.comments,
      shares: acc.shares + r.metrics.shares,
    }),
    { reach: 0, linkClicks: 0, reactions: 0, comments: 0, shares: 0 }
  );
}

function summarizeByCategory(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = row.loaiChatLieu || "(không rõ)";
    if (!map.has(key)) map.set(key, { count: 0, reach: 0, linkClicks: 0, comments: 0, shares: 0 });
    const agg = map.get(key);
    agg.count += 1;
    agg.reach += row.metrics.reach;
    agg.linkClicks += row.metrics.linkClicks;
    agg.comments += row.metrics.comments;
    agg.shares += row.metrics.shares;
  }
  return [...map.entries()]
    .map(([category, agg]) => ({
      category,
      ...agg,
      avgLinkClicks: agg.count ? agg.linkClicks / agg.count : 0,
      clickThroughRate: agg.reach ? ((agg.linkClicks / agg.reach) * 100).toFixed(2) + "%" : "n/a",
    }))
    .sort((a, b) => b.avgLinkClicks - a.avgLinkClicks);
}

// Tính điểm hiệu quả trung bình (lượt click/bài) cho từng chất liệu, dựa trên toàn bộ bài trong
// khung đưa vào (khuyến nghị dùng khung rộng nhất — Quý — để đỡ bị nhiễu bởi mẫu nhỏ). Chỉ tính cho
// chất liệu xuất hiện ít nhất 1 bài có số liệu — không suy đoán cho chất liệu chưa từng dùng.
function computeFactScores(rows) {
  const map = new Map(); // factId -> { totalClicks, count }
  for (const row of rows) {
    for (const factId of row.factIds) {
      if (!map.has(factId)) map.set(factId, { totalClicks: 0, count: 0 });
      const agg = map.get(factId);
      agg.totalClicks += row.metrics.linkClicks;
      agg.count += 1;
    }
  }
  const result = new Map();
  for (const [factId, agg] of map.entries()) {
    result.set(factId, { avgLinkClicks: agg.totalClicks / agg.count, sampleSize: agg.count });
  }
  return result;
}

function postSummaryLine(r) {
  return (
    `${r.title} (${r.ngayDang}, ${r.loai}, ${r.loaiChatLieu || "chưa rõ nhóm"}) — ` +
    `Reach: ${r.metrics.reach} | Click link: ${r.metrics.linkClicks} | Reactions: ${r.metrics.reactions} | ` +
    `Comments: ${r.metrics.comments} | Shares: ${r.metrics.shares} | Link: ${r.link}`
  );
}

function buildReportBlocks({ windowData, factScores }) {
  const top = (list, n) => list.slice(0, n);
  const blocks = [];

  blocks.push({
    type: "callout",
    icon: "⚠️",
    text:
      'Lưu ý cách đọc báo cáo này: "Click vào link" là số liệu Facebook đo được người bấm vào link trong bài (bao gồm link /quiz) — đây là proxy GẦN với chuyển đổi, KHÔNG phải số người đã làm xong bài test VAKAD thật sự. Muốn biết chính xác ai đã hoàn thành quiz từ bài nào, cần gắn Google Analytics/Pixel trên landing page kèm mã theo dõi riêng từng bài (chưa làm ở bản này).',
  });

  blocks.push({
    type: "callout",
    icon: "🔁",
    text:
      'Điểm hiệu quả (click TB) của từng chất liệu (tính theo khung Quý — 90 ngày, ổn định nhất) đã được ghi ngược vào ngân hàng sự thật. Từ tuần này, weekly-plan sẽ tự ưu tiên khai thác thêm các chất liệu có điểm cao, thay vì chỉ xoay vòng đều theo số lần đã dùng như trước.',
  });

  for (const w of windowData) {
    blocks.push({ type: "divider" });
    blocks.push({ type: "heading_2", text: `Khung: ${w.label} — ${w.rows.length} bài` });

    if (w.rows.length === 0) {
      blocks.push({ type: "paragraph", text: "Chưa có bài nào trong khung thời gian này." });
      continue;
    }

    blocks.push({
      type: "paragraph",
      text: `Reach cộng dồn: ${w.totals.reach}. Tổng lượt click vào link: ${w.totals.linkClicks}. Tổng bình luận + chia sẻ (tương tác thật): ${w.totals.comments + w.totals.shares} (reactions: ${w.totals.reactions}).`,
    });

    blocks.push({ type: "heading_2", text: "Top bài có lượt click vào link cao nhất (gần với chuyển đổi nhất)" });
    top(w.byLinkClicks, 5).forEach((r) => blocks.push({ type: "bulleted_list_item", text: postSummaryLine(r) }));

    blocks.push({ type: "heading_2", text: "Top bài có tương tác thật cao nhất (bình luận + chia sẻ)" });
    top(w.byRealEngagement, 5).forEach((r) => blocks.push({ type: "bulleted_list_item", text: postSummaryLine(r) }));

    blocks.push({ type: "heading_2", text: "Hiệu quả theo nhóm chất liệu chính (sắp theo click TB/bài, cao → thấp)" });
    w.categoryStats.forEach((c) =>
      blocks.push({
        type: "bulleted_list_item",
        text: `${c.category}: ${c.count} bài | Tổng reach: ${c.reach} | Tổng click link: ${c.linkClicks} | Click TB/bài: ${c.avgLinkClicks.toFixed(1)} | Tỷ lệ click/reach: ${c.clickThroughRate}`,
      })
    );
  }

  blocks.push({ type: "divider" });
  blocks.push({ type: "heading_2", text: `Top chất liệu riêng lẻ hiệu quả nhất (khung Quý, click TB/bài)` });
  const topFacts = [...factScores.entries()].sort((a, b) => b[1].avgLinkClicks - a[1].avgLinkClicks).slice(0, 10);
  if (topFacts.length === 0) {
    blocks.push({ type: "paragraph", text: "Chưa đủ dữ liệu để xếp hạng theo từng chất liệu." });
  } else {
    topFacts.forEach(([factId, score]) =>
      blocks.push({
        type: "bulleted_list_item",
        text: `Chất liệu (id ${factId}): click TB ${score.avgLinkClicks.toFixed(1)}/bài, dựa trên ${score.sampleSize} bài đã dùng.`,
      })
    );
  }

  return blocks;
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
