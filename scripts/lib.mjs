// Thư viện dùng chung cho cả 3 agent: research-listen, weekly-plan, daily-publish.
// Không có logic nghiệp vụ ở đây — chỉ có các hàm gọi API thô (Notion / Gemini / Facebook).

export function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Thiếu biến môi trường bắt buộc: ${name}`);
    process.exit(1);
  }
  return v;
}

export function optionalEnv(name, fallback) {
  return process.env[name] || fallback;
}

// ==================== NOTION ====================
// Dùng API version mới hỗ trợ multi-source database (data source id dạng collection://...).
// Nếu Notion đổi format trong tương lai, chỉ cần sửa NOTION_VERSION ở đây.
export const NOTION_VERSION = "2025-09-03";

export function notionHeaders() {
  return {
    Authorization: `Bearer ${requireEnv("NOTION_TOKEN")}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };
}

export async function notionQueryDataSource(dataSourceId, body) {
  const res = await fetch(`https://api.notion.com/v1/data_sources/${dataSourceId}/query`, {
    method: "POST",
    headers: notionHeaders(),
    body: JSON.stringify(body || {}),
  });
  return expectOk(res, `Notion query data source ${dataSourceId}`);
}

// Giống notionQueryDataSource nhưng tự động lặp qua hết các trang (Notion trả tối đa 100 dòng/lần).
// Dùng khi số dòng có thể vượt 100 theo thời gian (ví dụ: toàn bộ bài đã đăng trong 90 ngày).
export async function notionQueryAllPages(dataSourceId, body, { maxPages = 20 } = {}) {
  let allResults = [];
  let cursor = undefined;
  for (let i = 0; i < maxPages; i++) {
    const data = await notionQueryDataSource(dataSourceId, {
      ...body,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    allResults = allResults.concat(data.results || []);
    if (!data.has_more) return allResults;
    cursor = data.next_cursor;
  }
  console.warn(`   (notionQueryAllPages dừng ở ${maxPages} trang / ${allResults.length} dòng — có thể còn dữ liệu chưa đọc hết, tăng maxPages nếu cần.)`);
  return allResults;
}

// "Chất liệu nguồn" trong Kế hoạch tuần được weekly-plan ghi kèm hậu tố "[ids:id1,id2,id3]" —
// hàm này tách các page id của chất liệu đã dùng cho 1 bài đăng ra để đối chiếu ngược lại ngân hàng
// sự thật (dùng khi tính điểm hiệu quả cho từng chất liệu).
export function parseFactIdsFromSourceField(text) {
  const match = String(text || "").match(/\[ids:([^\]]*)\]/);
  if (!match) return [];
  return match[1].split(",").map((s) => s.trim()).filter(Boolean);
}

export async function notionCreatePage({ parentDataSourceId, properties, icon }) {
  const res = await fetch(`https://api.notion.com/v1/pages`, {
    method: "POST",
    headers: notionHeaders(),
    body: JSON.stringify({
      parent: { type: "data_source_id", data_source_id: parentDataSourceId },
      properties,
      ...(icon ? { icon } : {}),
    }),
  });
  return expectOk(res, "Notion create page");
}

// Tạo 1 trang Notion thường (không phải dòng trong database), dùng "children" dạng block thô của
// Notion API — API gốc của Notion KHÔNG nhận markdown trực tiếp, phải viết đúng type từng block.
// `blocks` là mảng mô tả đơn giản, hỗ trợ các type: heading_2, paragraph, bulleted_list_item,
// callout, divider. Hàm này tự chuyển sang đúng format Notion cần.
export async function notionCreatePageWithBlocks({ parentPageId, title, blocks }) {
  const children = blocks.map((b) => toNotionBlock(b));
  const res = await fetch(`https://api.notion.com/v1/pages`, {
    method: "POST",
    headers: notionHeaders(),
    body: JSON.stringify({
      parent: { type: "page_id", page_id: parentPageId },
      properties: { title: notionTitleProp(title) },
      children,
    }),
  });
  return expectOk(res, "Notion create page (blocks)");
}

function toNotionBlock(b) {
  const richText = (text) => [{ type: "text", text: { content: String(text || "").slice(0, 1900) } }];
  switch (b.type) {
    case "divider":
      return { object: "block", type: "divider", divider: {} };
    case "heading_2":
      return { object: "block", type: "heading_2", heading_2: { rich_text: richText(b.text) } };
    case "callout":
      return {
        object: "block",
        type: "callout",
        callout: { rich_text: richText(b.text), icon: { type: "emoji", emoji: b.icon || "⚠️" } },
      };
    case "bulleted_list_item":
      return { object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: richText(b.text) } };
    case "paragraph":
    default:
      return { object: "block", type: "paragraph", paragraph: { rich_text: richText(b.text) } };
  }
}

export async function notionUpdatePage(pageId, properties) {
  const res = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
    method: "PATCH",
    headers: notionHeaders(),
    body: JSON.stringify({ properties }),
  });
  return expectOk(res, `Notion update page ${pageId}`);
}

export function notionTitleProp(text) {
  return { title: [{ type: "text", text: { content: text } }] };
}
export function notionRichTextProp(text) {
  return { rich_text: [{ type: "text", text: { content: String(text || "").slice(0, 1900) } }] };
}
export function notionSelectProp(name) {
  return name ? { select: { name } } : { select: null };
}
export function notionNumberProp(n) {
  return { number: n };
}
export function notionUrlProp(url) {
  return { url: url || null };
}
export function notionDateProp(isoDate) {
  return { date: isoDate ? { start: isoDate } : null };
}

export function getTitleText(prop) {
  return (prop?.title || []).map((t) => t.plain_text).join("") || "";
}
export function getRichText(prop) {
  return (prop?.rich_text || []).map((t) => t.plain_text).join("") || "";
}
export function getSelectName(prop) {
  return prop?.select?.name || "";
}
export function getNumber(prop) {
  return typeof prop?.number === "number" ? prop.number : 0;
}
export function getUrl(prop) {
  return prop?.url || "";
}
export function getDateStart(prop) {
  return prop?.date?.start || "";
}

// ==================== GEMINI ====================
// LƯU Ý: Google đổi tên/API model Gemini khá thường xuyên (đã từng xảy ra: gemini-2.5-flash bị
// ngừng cấp cho user mới, Imagen bị khai tử hẳn giữa năm 2026). Nếu script báo lỗi 404/"no longer
// available", vào https://ai.google.dev/gemini-api/docs/models xem tên model mới nhất, rồi cập
// nhật lại giá trị mặc định dưới đây HOẶC set biến môi trường/secret cùng tên đè lên mà không cần sửa code.
export const GEMINI_TEXT_MODEL = optionalEnv("GEMINI_TEXT_MODEL", "gemini-3.6-flash");
export const GEMINI_IMAGE_MODEL = optionalEnv("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-image");
export const GEMINI_VIDEO_MODEL = optionalEnv("GEMINI_VIDEO_MODEL", "veo-3.1-generate-preview");

export async function geminiGenerateText(prompt, { useSearchGrounding = false } = {}) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
  };
  if (useSearchGrounding) {
    body.tools = [{ google_search: {} }];
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TEXT_MODEL}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
  const data = await expectOk(res, "Gemini generateContent");
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  if (!text) throw new Error("Gemini không trả về nội dung văn bản. Response: " + JSON.stringify(data).slice(0, 500));
  const sources = (data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
    .map((c) => c?.web?.uri)
    .filter(Boolean);
  return { text, sources };
}

// Cố gắng trích xuất JSON (mảng hoặc object) từ text trả về của Gemini,
// kể cả khi model bọc trong ```json ... ``` hoặc có thêm chữ thừa trước/sau.
export function extractJson(text) {
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1] : text;
  const start = candidate.search(/[[{]/);
  const lastCurly = candidate.lastIndexOf("}");
  const lastBracket = candidate.lastIndexOf("]");
  const end = Math.max(lastCurly, lastBracket);
  if (start === -1 || end === -1) throw new Error("Không tìm thấy JSON trong phản hồi Gemini: " + text.slice(0, 300));
  const jsonStr = candidate.slice(start, end + 1);
  return JSON.parse(jsonStr);
}

// Tạo ảnh qua "Interactions API" (thay cho Imagen cũ dùng endpoint :predict — Imagen đã bị Google
// khai tử giữa năm 2026). Nếu sau này lỗi ở đây, kiểm tra https://ai.google.dev/gemini-api/docs/image-generation
export async function geminiGenerateImage(prompt) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ model: GEMINI_IMAGE_MODEL, input: prompt }),
  });
  const data = await expectOk(res, "Gemini Interactions API (tạo ảnh)");
  const contentBlocks = (data?.steps || []).flatMap((step) => step?.content || []);
  const imageBlock = contentBlocks.find((c) => c?.type === "image");
  const base64 = imageBlock?.data || imageBlock?.bytesBase64Encoded;
  if (!base64) {
    throw new Error(
      "Không tìm thấy dữ liệu ảnh trong response Interactions API — Google có thể đã đổi cấu trúc response, kiểm tra https://ai.google.dev/gemini-api/docs/image-generation. Response: " +
        JSON.stringify(data).slice(0, 500)
    );
  }
  return Buffer.from(base64, "base64");
}

// Veo chạy dạng long-running operation: gọi predictLongRunning -> poll operation -> tải video.
// LƯU Ý: đây là phần dễ lỗi thời nhất nếu Google đổi format API Veo — nếu script báo lỗi ở bước
// này, hãy kiểm tra tài liệu mới nhất tại https://ai.google.dev/gemini-api/docs/video và sửa lại
// hàm này cho khớp field name mới.
export async function geminiGenerateVideo(prompt, { pollIntervalMs = 10000, maxWaitMs = 6 * 60 * 1000 } = {}) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VIDEO_MODEL}:predictLongRunning`,
    {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ instances: [{ prompt }], parameters: { aspectRatio: "9:16" } }),
    }
  );
  const startData = await expectOk(startRes, "Gemini Veo predictLongRunning");
  const opName = startData?.name;
  if (!opName) throw new Error("Không nhận được operation name từ Veo. Response: " + JSON.stringify(startData).slice(0, 500));

  const deadline = Date.now() + maxWaitMs;
  let opData = startData;
  while (!opData?.done) {
    if (Date.now() > deadline) {
      throw new Error(`Veo chạy quá lâu (>${Math.round(maxWaitMs / 1000)}s) mà chưa xong, dừng lại. Operation: ${opName}`);
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
    const pollRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/${opName}?key=${apiKey}`);
    opData = await expectOk(pollRes, "Gemini Veo poll operation");
  }

  if (opData.error) {
    throw new Error("Veo trả về lỗi: " + JSON.stringify(opData.error).slice(0, 500));
  }

  // Thử nhiều field name khả dĩ vì Google có thể đổi cấu trúc theo thời gian.
  const response = opData.response || {};
  const sample =
    response?.generateVideoResponse?.generatedSamples?.[0]?.video ||
    response?.predictions?.[0]?.video ||
    response?.videos?.[0];
  const videoUri = sample?.uri || sample?.videoUri;
  const base64 = sample?.bytesBase64Encoded;

  if (base64) {
    return Buffer.from(base64, "base64");
  }
  if (videoUri) {
    const fileRes = await fetch(videoUri.includes("key=") ? videoUri : `${videoUri}${videoUri.includes("?") ? "&" : "?"}key=${apiKey}`);
    if (!fileRes.ok) throw new Error(`Tải video Veo thất bại (HTTP ${fileRes.status})`);
    const arrBuf = await fileRes.arrayBuffer();
    return Buffer.from(arrBuf);
  }
  throw new Error("Không tìm thấy video trong response Veo. Response: " + JSON.stringify(opData).slice(0, 500));
}

// ==================== FACEBOOK ====================
export const FB_API_VERSION = optionalEnv("FB_API_VERSION", "v21.0");

export async function fbPostPhoto(caption, imageBuffer) {
  const pageId = requireEnv("FB_PAGE_ID");
  const token = requireEnv("FB_PAGE_ACCESS_TOKEN");
  const form = new FormData();
  form.append("caption", caption);
  form.append("access_token", token);
  form.append("source", new Blob([imageBuffer], { type: "image/png" }), "post.png");
  const res = await fetch(`https://graph.facebook.com/${FB_API_VERSION}/${pageId}/photos`, {
    method: "POST",
    body: form,
  });
  const data = await expectOk(res, "Facebook Graph API /photos");
  return await resolvePermalink(data.post_id || data.id);
}

export async function fbPostVideo(caption, videoBuffer) {
  const pageId = requireEnv("FB_PAGE_ID");
  const token = requireEnv("FB_PAGE_ACCESS_TOKEN");
  const form = new FormData();
  form.append("description", caption);
  form.append("access_token", token);
  form.append("source", new Blob([videoBuffer], { type: "video/mp4" }), "post.mp4");
  const res = await fetch(`https://graph-video.facebook.com/${FB_API_VERSION}/${pageId}/videos`, {
    method: "POST",
    body: form,
  });
  const data = await expectOk(res, "Facebook Graph API /videos");
  return await resolvePermalink(data.id);
}

async function resolvePermalink(id) {
  const token = requireEnv("FB_PAGE_ACCESS_TOKEN");
  let permalink = null;
  try {
    const res = await fetch(
      `https://graph.facebook.com/${FB_API_VERSION}/${id}?fields=permalink_url&access_token=${token}`
    );
    const data = await res.json();
    permalink = data.permalink_url ? `https://www.facebook.com${data.permalink_url}` : null;
  } catch {
    // không chặn luồng chính nếu bước lấy permalink lỗi
  }
  return { id, permalink: permalink || `https://www.facebook.com/${id}` };
}

// Lấy số liệu hiệu quả của 1 bài đăng: reach (post_impressions), lượt click vào link (proxy gần
// nhất với "chuyển đổi" mà không cần đụng vào landing page), và tương tác thật (reactions/comments/
// shares). Mỗi phần đều bọc try/catch riêng — 1 phần lỗi (ví dụ post đã bị xoá, hoặc metric đổi tên)
// không làm hỏng cả báo cáo, chỉ trả về 0/null cho đúng phần đó.
export async function fbGetPostMetrics(postId) {
  const token = requireEnv("FB_PAGE_ACCESS_TOKEN");
  const metrics = { reach: 0, linkClicks: 0, reactions: 0, comments: 0, shares: 0 };

  try {
    const res = await fetch(
      `https://graph.facebook.com/${FB_API_VERSION}/${postId}?fields=reactions.summary(true),comments.summary(true),shares&access_token=${token}`
    );
    const data = await expectOk(res, `Facebook Graph API (thông tin bài ${postId})`);
    metrics.reactions = data?.reactions?.summary?.total_count || 0;
    metrics.comments = data?.comments?.summary?.total_count || 0;
    metrics.shares = data?.shares?.count || 0;
  } catch (err) {
    console.warn(`   (không lấy được reactions/comments/shares của ${postId}: ${err.message})`);
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${FB_API_VERSION}/${postId}/insights?metric=post_impressions,post_clicks&access_token=${token}`
    );
    const data = await expectOk(res, `Facebook Graph API insights (${postId})`);
    for (const row of data?.data || []) {
      const value = row?.values?.[0]?.value;
      if (row.name === "post_impressions") metrics.reach = value || 0;
      if (row.name === "post_clicks") metrics.linkClicks = value || 0;
    }
  } catch (err) {
    console.warn(`   (không lấy được insights của ${postId}, có thể do quyền hoặc metric đã đổi tên: ${err.message})`);
  }

  return metrics;
}

// Lấy các bình luận gần đây trên Page (từ các bài đăng gần nhất) để làm chất liệu CSKH.
export async function fbGetRecentComments({ maxPosts = 10, maxCommentsPerPost = 20 } = {}) {
  const pageId = requireEnv("FB_PAGE_ID");
  const token = requireEnv("FB_PAGE_ACCESS_TOKEN");
  const postsRes = await fetch(
    `https://graph.facebook.com/${FB_API_VERSION}/${pageId}/posts?fields=id,created_time&limit=${maxPosts}&access_token=${token}`
  );
  const postsData = await expectOk(postsRes, "Facebook Graph API /posts");
  const allComments = [];
  for (const post of postsData.data || []) {
    try {
      const commentsRes = await fetch(
        `https://graph.facebook.com/${FB_API_VERSION}/${post.id}/comments?fields=message&limit=${maxCommentsPerPost}&access_token=${token}`
      );
      const commentsData = await expectOk(commentsRes, `Facebook Graph API /comments (${post.id})`);
      for (const c of commentsData.data || []) {
        if (c.message) allComments.push(c.message);
      }
    } catch (err) {
      console.warn(`   (bỏ qua bình luận của post ${post.id}: ${err.message})`);
    }
  }
  return allComments;
}

export async function expectOk(res, label) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${label} lỗi (HTTP ${res.status}): ${JSON.stringify(data).slice(0, 800)}`);
  }
  return data;
}

// ==================== NGÀY GIỜ (giờ Việt Nam, UTC+7) ====================
export function nowVietnam() {
  const now = new Date();
  return new Date(now.getTime() + 7 * 60 * 60 * 1000);
}
export function isoDateVietnam(d) {
  return d.toISOString().slice(0, 10);
}
