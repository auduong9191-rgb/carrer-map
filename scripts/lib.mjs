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
// Notion giới hạn mỗi object rich_text tối đa 2000 ký tự — với nội dung dài (ví dụ cột "Prompt
// ảnh/clip" của Clip giờ gộp cả thẻ chữ + kịch bản giọng đọc + prompt ảnh) cần chia thành nhiều
// object nối tiếp trong cùng mảng rich_text thay vì cắt cụt mất phần cuối như trước.
export function notionRichTextProp(text, { maxTotalChars = 10000 } = {}) {
  const full = String(text || "").slice(0, maxTotalChars);
  const CHUNK = 1900;
  const chunks = [];
  for (let i = 0; i < full.length; i += CHUNK) chunks.push(full.slice(i, i + CHUNK));
  if (chunks.length === 0) chunks.push("");
  return { rich_text: chunks.map((c) => ({ type: "text", text: { content: c } })) };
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
export const GEMINI_TTS_MODEL = optionalEnv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts");
export const GEMINI_TTS_VOICE = optionalEnv("GEMINI_TTS_VOICE", "Kore");

// LƯU Ý QUAN TRỌNG (thêm 15/8, sau khi phát hiện nhiều bài đăng thật bị CỤT NGANG, không có CTA/kết
// bài): trước đây hàm này không đặt `maxOutputTokens` và không kiểm tra `finishReason` — nếu Gemini bị
// cắt ngang giữa chừng (hết token, hoặc bị chặn an toàn), hàm vẫn âm thầm trả về đúng phần text dở dang
// đó như thể là kết quả hoàn chỉnh, khiến `extractJson` ở nơi gọi hoặc thất bại rồi rơi vào nhánh dự
// phòng "lưu caption thô" (dở dang y hệt), hoặc tệ hơn là parse "thành công" một JSON có field caption
// bị cắt cụt. Giờ luôn đặt `maxOutputTokens` đủ rộng rãi VÀ ném lỗi rõ ràng ngay khi phát hiện bị cắt,
// để nơi gọi (draftSlotContent trong weekly-plan.mjs) có thể retry thay vì âm thầm dùng nội dung hỏng.
export async function geminiGenerateText(prompt, { useSearchGrounding = false, maxOutputTokens = 8192 } = {}) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens },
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
  const finishReason = data?.candidates?.[0]?.finishReason;
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  if (!text) throw new Error("Gemini không trả về nội dung văn bản. Response: " + JSON.stringify(data).slice(0, 500));
  if (finishReason && finishReason !== "STOP") {
    // MAX_TOKENS = hết token giữa chừng, SAFETY/RECITATION/... = bị chặn giữa chừng — trong mọi trường
    // hợp này, `text` chỉ là phần dở dang, KHÔNG được dùng làm nội dung cuối cùng.
    throw new Error(
      `Gemini dừng bất thường (finishReason=${finishReason}) trước khi viết xong — nội dung nhận được chỉ dài ${text.length} ký tự và nhiều khả năng bị cắt cụt, không dùng được. Cân nhắc tăng maxOutputTokens hoặc rút ngắn yêu cầu.`
    );
  }
  const sources = (data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
    .map((c) => c?.web?.uri)
    .filter(Boolean);
  return { text, sources };
}

// Thêm 15/8 — đánh dấu dùng chung giữa weekly-plan.mjs (khi gắn vào caption/tiêu đề của 1 dòng mà
// Gemini không viết xong được sau nhiều lần thử) và daily-publish.mjs (lưới an toàn cuối cùng: từ chối
// đăng nếu caption còn dính marker này, kể cả khi dòng đó lỡ bị đổi thành "Đã duyệt").
export const MANUAL_REVIEW_MARKER = "⚠️ CẦN ÂU DƯƠNG TỰ VIẾT LẠI ⚠️";

// Thêm 15/8 — kiểm tra nhanh xem 1 caption đã sinh ra có VẺ đầy đủ hay không (không bảo đảm 100%
// đúng nội dung, chỉ bắt các trường hợp cụt ngang rõ ràng): quá ngắn so với yêu cầu, hoặc không kết
// thúc bằng dấu câu/hashtag hợp lệ (dấu hiệu rõ nhất của việc bị cắt giữa câu). Dùng ở cả nơi SINH
// caption (weekly-plan.mjs, để quyết định có retry không) lẫn nơi ĐĂNG caption (daily-publish.mjs, làm
// lưới an toàn cuối cùng trước khi đăng thật lên Facebook).
export function looksCompleteCaption(caption, { minChars = 150 } = {}) {
  const trimmed = String(caption || "").trim();
  if (trimmed.length < minChars) return false;
  const lastLine = trimmed.split("\n").filter(Boolean).pop() || "";
  // Hợp lệ nếu đoạn cuối cùng là hashtag (CTA/hashtag thường ở cuối bài), hoặc câu cuối cùng kết
  // thúc bằng dấu câu/emoji thường dùng để chốt bài.
  if (/^#\S+/.test(lastLine.trim())) return true;
  return /[.!?…"”)]$/u.test(trimmed) || /\p{Emoji_Presentation}$/u.test(trimmed);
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

// ==================== GOOGLE TRENDS ====================
// Google Trends KHÔNG có API chính thức có key — dùng RSS feed công khai (không cần đăng ký gì).
// LƯU Ý: đây là endpoint KHÔNG chính thức, Google có thể đổi đường dẫn/định dạng theo thời gian
// (tương tự lưu ý về model Gemini ở trên). Nếu hàm này liên tục trả về mảng rỗng hoặc lỗi, thử tìm
// lại URL RSS "Trending now" mới nhất cho Việt Nam (tìm "google trends rss feed" + geo=VN), hoặc bỏ
// qua bước này — research-listen.mjs vẫn chạy tiếp bình thường nếu Google Trends lỗi.
export async function fetchGoogleTrendsVN({ maxTopics = 20 } = {}) {
  const urls = [
    "https://trends.google.com/trending/rss?geo=VN",
    "https://trends.google.com/trends/trendingsearches/daily/rss?geo=VN",
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; TiaraEduBot/1.0)" } });
      if (!res.ok) continue;
      const xml = await res.text();
      const titles = [...xml.matchAll(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/g)]
        .map((m) => m[1].trim())
        .filter((t) => t && !/search trends|daily search|trending now/i.test(t));
      if (titles.length > 0) return titles.slice(0, maxTopics);
    } catch (err) {
      console.warn(`   (Google Trends RSS lỗi ở ${url}: ${err.message})`);
    }
  }
  return [];
}

// ==================== GEMINI TEXT-TO-SPEECH (giọng đọc tiếng Việt) ====================
// Chỉ dùng cho 1 số ít Clip/tuần (xem VOICEOVER_CLIPS_PER_WEEK trong weekly-plan.mjs) — phần lớn
// Clip là "chạy chữ" thuần, không có giọng đọc, xem composeClipVideo bên dưới.
// Gemini TTS trả về audio thô dạng PCM 16-bit, mono, 24kHz, KHÔNG có header WAV — phải tự bọc
// header WAV trước khi ffmpeg dùng được (xem pcmToWav). Không có mốc thời gian theo từ trong response.
export async function geminiGenerateSpeechWav(text, { voiceName = GEMINI_TTS_VOICE } = {}) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        },
      }),
    }
  );
  const data = await expectOk(res, "Gemini TTS generateContent");
  const part = data?.candidates?.[0]?.content?.parts?.[0];
  const base64 = part?.inlineData?.data;
  if (!base64) {
    throw new Error("Gemini TTS không trả về audio. Response: " + JSON.stringify(data).slice(0, 500));
  }
  const pcm = Buffer.from(base64, "base64");
  return pcmToWav(pcm, { sampleRate: 24000, numChannels: 1, bitsPerSample: 16 });
}

function pcmToWav(pcmBuffer, { sampleRate, numChannels, bitsPerSample }) {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

// ==================== ĐỊNH DẠNG "CLIP CHẠY CHỮ" LƯU TRONG NOTION ====================
// Với slot "Clip", cột "Prompt ảnh/clip" trên Notion lưu TOÀN BỘ nội dung thẻ chữ + prompt ảnh nền
// gộp trong 1 ô rich text theo định dạng có nhãn dưới đây (KHÔNG dùng JSON để Âu Dương vẫn đọc/sửa
// trực tiếp được như văn bản thường khi duyệt trên Notion).
const CLIP_MARK_TITLE = "[TIÊU ĐỀ THẺ]";
const CLIP_MARK_ITEMS = "[DANH SÁCH Ý]";
const CLIP_MARK_NOTE = "[GHI CHÚ CUỐI]";
const CLIP_MARK_IMPORTANT = "[NHẤN MẠNH]";
const CLIP_MARK_HAS_VOICE = "[CÓ GIỌNG ĐỌC]";
const CLIP_MARK_VOICE_SCRIPT = "[KỊCH BẢN GIỌNG ĐỌC]";
const CLIP_MARK_IMAGE = "[ẢNH NỀN]";
const CLIP_MARKERS_ORDER = [
  CLIP_MARK_TITLE,
  CLIP_MARK_ITEMS,
  CLIP_MARK_NOTE,
  CLIP_MARK_IMPORTANT,
  CLIP_MARK_HAS_VOICE,
  CLIP_MARK_VOICE_SCRIPT,
  CLIP_MARK_IMAGE,
];

export function buildClipSpecText({
  cardTitle,
  cardItems,
  cardNote,
  importantAnnouncement,
  hasVoiceover,
  voiceoverScript,
  imagePrompt,
}) {
  const itemsText = (cardItems || [])
    .map((it, i) => `${i + 1}. ${it.heading}\n${it.detail}`)
    .join("\n");
  return [
    CLIP_MARK_TITLE, cardTitle || "",
    "", CLIP_MARK_ITEMS, itemsText,
    "", CLIP_MARK_NOTE, cardNote || "",
    "", CLIP_MARK_IMPORTANT, importantAnnouncement ? "true" : "false",
    "", CLIP_MARK_HAS_VOICE, hasVoiceover ? "true" : "false",
    "", CLIP_MARK_VOICE_SCRIPT, voiceoverScript || "",
    "", CLIP_MARK_IMAGE, imagePrompt || "",
  ].join("\n");
}

// Cắt 1 đoạn text đã ghép sẵn thành phần nằm giữa 2 nhãn (marker) liên tiếp trong CLIP_MARKERS_ORDER.
function sliceBetweenMarkers(raw, marker) {
  const startIdx = raw.indexOf(marker);
  if (startIdx === -1) return "";
  const afterMarker = startIdx + marker.length;
  let endIdx = raw.length;
  for (const m of CLIP_MARKERS_ORDER) {
    if (m === marker) continue;
    const idx = raw.indexOf(m, afterMarker);
    if (idx !== -1 && idx < endIdx) endIdx = idx;
  }
  return raw.slice(afterMarker, endIdx).trim();
}

export function parseClipSpec(text) {
  const raw = String(text || "");
  const itemsBlock = sliceBetweenMarkers(raw, CLIP_MARK_ITEMS);
  const cardItems = [];
  if (itemsBlock) {
    const chunks = itemsBlock.split(/\n(?=\d+\.\s)/); // tách theo mỗi dòng bắt đầu bằng "1. ", "2. "...
    for (const chunk of chunks) {
      const m = chunk.match(/^\d+\.\s*(.+?)\n([\s\S]*)$/);
      if (m) {
        cardItems.push({ heading: m[1].trim(), detail: m[2].trim() });
      } else if (chunk.trim()) {
        cardItems.push({ heading: chunk.replace(/^\d+\.\s*/, "").trim(), detail: "" });
      }
    }
  }
  return {
    cardTitle: sliceBetweenMarkers(raw, CLIP_MARK_TITLE),
    cardItems,
    cardNote: sliceBetweenMarkers(raw, CLIP_MARK_NOTE),
    importantAnnouncement: sliceBetweenMarkers(raw, CLIP_MARK_IMPORTANT) === "true",
    hasVoiceover: sliceBetweenMarkers(raw, CLIP_MARK_HAS_VOICE) === "true",
    voiceoverScript: sliceBetweenMarkers(raw, CLIP_MARK_VOICE_SCRIPT),
    imagePrompt: sliceBetweenMarkers(raw, CLIP_MARK_IMAGE),
  };
}

// ==================== DỰNG "CLIP CHẠY CHỮ" (ffmpeg) ====================
// Ghép 1 ảnh nền AI (mờ nhẹ + zoom chậm kiểu Ken Burns) + 1 thẻ chữ dạng checklist (đúng bảng màu
// Tiara Edu, tự xuống dòng) + nhạc nền không lời (+ giọng đọc thật nếu hasVoiceover) thành video dọc
// 1080x1920 để đăng dạng Clip. Cần ffmpeg + ffprobe có sẵn (GitHub Actions ubuntu-latest có sẵn) và
// 1 font hỗ trợ dấu tiếng Việt (cài qua apt gói fonts-noto-core trong daily-publish.yml).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const execFileAsync = promisify(execFile);

const CLIP_FONT_BOLD_PATH = optionalEnv("CLIP_FONT_BOLD_PATH", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf");
const CLIP_FONT_REGULAR_PATH = optionalEnv("CLIP_FONT_REGULAR_PATH", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf");
const CLIP_MUSIC_DIR = optionalEnv("CLIP_MUSIC_DIR", path.join(process.cwd(), "assets", "music"));

// Bảng màu — LẤY ĐÚNG theo scripts/image-style.md (pastel mặc định, burgundy khi nhấn mạnh).
const CLIP_COLORS = {
  pastelBg: "0xF5E9DC",
  pastelCard: "0xF7D9C4",
  pastelHeading: "0x7A2E2E", // burgundy dùng làm chữ nhấn ngay cả trên nền pastel
  pastelDetail: "0x3A2A22",
  burgundyBg: "0x7A2E2E",
  burgundyCard: "0x8C3A3A",
  burgundyHeading: "0xF7D9C4",
  burgundyDetail: "0xF3E4DA",
};

function charsPerLine(fontSize, boxWidth, factor) {
  return Math.max(6, Math.floor(boxWidth / (fontSize * factor)));
}
function wrapClipText(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cand.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cand;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

// Ước lượng thời lượng clip (giây) đủ để đọc hết thẻ chữ khi KHÔNG có giọng đọc — dựa theo tổng số
// ký tự hiển thị, tốc độ đọc lướt trung bình ~14 ký tự/giây cho video ngắn, cộng thêm thời gian đệm
// đầu/cuối. Theo yêu cầu Âu Dương: MỌI clip (chạy chữ hay có giọng đọc) đều tối đa 10 giây — clip
// ngắn dạng thẻ chữ, không cần dài. Clamp trong khoảng 6-10s: đủ ngắn để không lê thê khi nội dung
// ít, nhưng không bao giờ vượt trần 10s.
export function estimateCardReadingSeconds({ cardTitle, cardItems, cardNote }) {
  const totalChars =
    (cardTitle || "").length +
    (cardItems || []).reduce((sum, it) => sum + (it.heading || "").length + (it.detail || "").length, 0) +
    (cardNote || "").length;
  const seconds = totalChars / 14 + 3.5;
  return Math.max(6, Math.min(10, Math.round(seconds)));
}

export async function getMediaDurationSeconds(filePath) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  const seconds = parseFloat(stdout.trim());
  if (!seconds || Number.isNaN(seconds)) throw new Error(`Không đọc được thời lượng file: ${filePath}`);
  return seconds;
}

export async function getImageDimensions(filePath) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height",
    "-of", "csv=s=x:p=0",
    filePath,
  ]);
  const [width, height] = stdout.trim().split("x").map(Number);
  if (!width || !height) throw new Error(`Không đọc được kích thước ảnh: ${filePath}`);
  return { width, height };
}

// ==================== ÉP TỶ LỆ KHUNG HÌNH 4:5 DỌC (ffmpeg) ====================
// Gemini không phải lúc nào cũng tuân thủ đúng tỷ lệ khung hình được yêu cầu trong prompt (xem
// scripts/image-style.md mục "Tỷ lệ khung hình bắt buộc") — dễ ra ảnh vuông/ngang lệch với cách
// đăng ảnh dọc thật trên Facebook feed. Hàm này là lớp an toàn cuối: crop CĂN GIỮA ảnh Gemini trả về
// (dù là tỷ lệ nào) về đúng 4:5, rồi scale về kích thước cố định — chạy SAU geminiGenerateImage() và
// TRƯỚC overlayLogo() trong daily-publish.mjs. Nếu ảnh đã đúng tỷ lệ (sai số nhỏ) thì bỏ qua bước
// crop, giữ nguyên ảnh gốc để không mất chi tiết không cần thiết.
export async function cropToAspectRatio(imageBuffer, { ratio = 4 / 5, outputWidth = 1080 } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-crop-"));
  try {
    const inPath = path.join(dir, "in.png");
    const outPath = path.join(dir, "out.png");
    await writeFile(inPath, imageBuffer);

    const { width, height } = await getImageDimensions(inPath);
    const currentRatio = width / height;
    if (Math.abs(currentRatio - ratio) < 0.01) return imageBuffer;

    const outputHeight = Math.round(outputWidth / ratio);
    await execFileAsync("ffmpeg", [
      "-y",
      "-i", inPath,
      "-vf",
      `crop='if(gt(iw/ih,${ratio}),ih*${ratio},iw)':'if(gt(iw/ih,${ratio}),ih,iw/${ratio})',scale=${outputWidth}:${outputHeight}`,
      "-frames:v", "1",
      "-update", "1",
      outPath,
    ]);

    return await readFile(outPath);
  } catch (err) {
    console.warn(`   (Không crop được ảnh về đúng tỷ lệ 4:5, đăng nguyên ảnh gốc: ${err.message})`);
    return imageBuffer;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ==================== DÁN LOGO THẬT LÊN ẢNH (ffmpeg) ====================
// Trước đây nhờ Gemini tự "vẽ lại" logo vào trong prompt — hay bị méo/sai chi tiết ("logo vẽ lại
// xấu"). Giờ dùng file logo GỐC cố định (assets/logo/tiara-logo.png — PNG nền trong suốt, xuất từ
// file logo thật Âu Dương gửi, giữ nguyên không chỉnh sửa nội dung) và dán đè bằng ffmpeg sau khi
// Gemini tạo xong ảnh nền. Vị trí/kích thước tính theo % kích thước ảnh nền nên đúng dù Gemini trả
// về ảnh tỉ lệ nào. Nếu thiếu file logo (ví dụ máy dev chưa tải), bỏ qua bước này thay vì làm lỗi
// cả script — vẫn đăng được ảnh, chỉ là chưa có logo.
export const LOGO_PATH = optionalEnv("LOGO_PATH", path.join(process.cwd(), "assets", "logo", "tiara-logo.png"));
// Bản logo màu sáng (trắng), cùng hình/cùng tỉ lệ với LOGO_PATH, chỉ khác màu — dùng khi dán lên nền
// tối (nhóm jewel-tone) để logo đen gốc không bị chìm mất. Xem overlayLogo() bên dưới: hệ thống tự đo
// độ sáng thật của ảnh nền bằng ffmpeg rồi tự chọn đúng bản, không dựa vào mô tả/đoán của Gemini.
export const LOGO_LIGHT_PATH = optionalEnv("LOGO_LIGHT_PATH", path.join(process.cwd(), "assets", "logo", "tiara-logo-light.png"));
const LOGO_ASPECT_RATIO = 1096 / 928; // tỉ lệ rộng/cao thật của assets/logo/tiara-logo*.png — sửa lại nếu sau này đổi file logo khác tỉ lệ
// Ngưỡng độ sáng trung bình (thang luma 0-255, do ffmpeg signalstats đo) để quyết định nền là "tối"
// hay "sáng" — dưới ngưỡng này dùng LOGO_LIGHT_PATH, từ ngưỡng trở lên dùng LOGO_PATH (đen gốc).
const LOGO_BRIGHTNESS_THRESHOLD = 128;

// Đo độ sáng trung bình (luma, thang 0-255) của 1 ảnh bằng bộ lọc signalstats có sẵn trong ffmpeg —
// không cần thêm thư viện ngoài, đúng triết lý zero-dependency của cả dự án.
export async function getAverageLuma(filePath) {
  try {
    const { stdout } = await execFileAsync("ffmpeg", [
      "-i", filePath,
      "-vf", "signalstats,metadata=print:file=-",
      "-f", "null", "-",
    ]);
    const match = stdout.match(/YAVG=([\d.]+)/);
    if (!match) throw new Error("Không đọc được YAVG từ signalstats");
    return parseFloat(match[1]);
  } catch (err) {
    console.warn(`   (Không đo được độ sáng ảnh nền, mặc định coi là nền sáng (dùng logo đen): ${err.message})`);
    return 255;
  }
}

// Chọn đúng file logo (đen gốc / sáng) theo độ sáng nền đo được, có fallback nếu bản ưu tiên bị thiếu
// file — dùng chung cho overlayLogo() (ảnh Bài viết) và composeClipVideo() (watermark Clip). Trả về
// null nếu không tìm thấy file logo nào cả.
async function pickLogoPath(avgLuma) {
  const preferredLogoPath = avgLuma < LOGO_BRIGHTNESS_THRESHOLD ? LOGO_LIGHT_PATH : LOGO_PATH;
  const fallbackLogoPath = preferredLogoPath === LOGO_LIGHT_PATH ? LOGO_PATH : LOGO_LIGHT_PATH;
  try {
    await readFile(preferredLogoPath);
    return preferredLogoPath;
  } catch {
    try {
      await readFile(fallbackLogoPath);
      console.warn(`   (Không tìm thấy ${preferredLogoPath}, dùng tạm ${fallbackLogoPath} thay thế.)`);
      return fallbackLogoPath;
    } catch {
      console.warn(`   (Không tìm thấy file logo nào (${LOGO_PATH} / ${LOGO_LIGHT_PATH}) — bỏ qua bước dán logo, không phải lỗi nghiêm trọng.)`);
      return null;
    }
  }
}

export async function overlayLogo(
  imageBuffer,
  { widthRatio = 0.16, marginRatio = 0.045, position = "bottom-left", opacity = 1 } = {}
) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-logo-"));
  try {
    const bgPath = path.join(dir, "bg.png");
    const outPath = path.join(dir, "out.png");
    await writeFile(bgPath, imageBuffer);

    const avgLuma = await getAverageLuma(bgPath);
    const logoPath = await pickLogoPath(avgLuma);
    if (!logoPath) return imageBuffer;

    const { width: bgW, height: bgH } = await getImageDimensions(bgPath);
    const logoW = Math.round(bgW * widthRatio);
    const logoH = Math.round(logoW / LOGO_ASPECT_RATIO);
    const marginX = Math.round(bgW * marginRatio);
    const marginY = Math.round(bgH * marginRatio);

    let x, y;
    switch (position) {
      case "bottom-right":
        x = bgW - logoW - marginX;
        y = bgH - logoH - marginY;
        break;
      case "top-left":
        x = marginX;
        y = marginY;
        break;
      case "top-right":
        x = bgW - logoW - marginX;
        y = marginY;
        break;
      case "center":
        x = Math.round((bgW - logoW) / 2);
        y = Math.round((bgH - logoH) / 2);
        break;
      case "bottom-left":
      default:
        x = marginX;
        y = bgH - logoH - marginY;
        break;
    }

    // opacity: 1 = giữ nguyên (logo góc nhỏ như bình thường), <1 = làm mờ logo trước khi dán —
    // dùng cho watermark to giữa ảnh nền Clip (chống ăn cắp nội dung) mà không che hoàn toàn ảnh nền.
    await execFileAsync("ffmpeg", [
      "-y",
      "-i", bgPath,
      "-i", logoPath,
      "-filter_complex",
      `[1:v]scale=${logoW}:${logoH},format=rgba,colorchannelmixer=aa=${opacity}[logo];[0:v][logo]overlay=${x}:${y}`,
      "-frames:v", "1",
      "-update", "1",
      outPath,
    ]);

    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Chọn ngẫu nhiên 1 file nhạc nền không lời trong assets/music/ (bạn tự tải từ Meta Sound Collection
// rồi đặt file .mp3/.wav vào đúng thư mục này — xem assets/music/README.md). Trả về null nếu thư mục
// chưa có file nào, để composeClipVideo tự bỏ qua nhạc nền thay vì lỗi.
async function pickRandomMusicFile() {
  try {
    const files = (await readdir(CLIP_MUSIC_DIR)).filter((f) => /\.(mp3|wav|m4a)$/i.test(f));
    if (files.length === 0) return null;
    return path.join(CLIP_MUSIC_DIR, files[Math.floor(Math.random() * files.length)]);
  } catch {
    return null;
  }
}

export async function composeClipVideo({
  imageBuffer,
  cardTitle,
  cardItems,
  cardNote,
  importantAnnouncement,
  voiceoverWavBuffer, // null nếu clip này không có giọng đọc
  durationSec,
  outputPath,
}) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiara-clip-"));
  try {
    const imagePath = path.join(dir, "bg.png");
    await writeFile(imagePath, imageBuffer);

    const colors = importantAnnouncement
      ? { bg: CLIP_COLORS.burgundyBg, card: CLIP_COLORS.burgundyCard, heading: CLIP_COLORS.burgundyHeading, detail: CLIP_COLORS.burgundyDetail }
      : { bg: CLIP_COLORS.pastelBg, card: CLIP_COLORS.pastelCard, heading: CLIP_COLORS.pastelHeading, detail: CLIP_COLORS.pastelDetail };

    const CARD_W = 960, PAD_X = 100;
    const contentWidth = CARD_W - PAD_X * 2;
    const BOLD_FACTOR = 0.62, REG_FACTOR = 0.53;
    const ITEM_GAP = 30;
    const PAD_TOP = 70, PAD_BOTTOM = 70, GAP_TITLE_ITEMS = 46;
    const lineGap = 1.3;

    // An toàn khi nội dung dài hơn khuyến nghị trong prompt (3-5 ý, mỗi ý ngắn) — làm theo 2 bước:
    // (1) tự thu nhỏ cỡ chữ dần tới CỠ TỐI THIỂU (60% cỡ gốc — không thu nhỏ hơn để chữ vẫn đọc được);
    // (2) nếu vẫn tràn khung hình dù đã ở cỡ tối thiểu, CẮT BỚT các mục cuối (giữ nguyên các mục đầu
    // theo đúng thứ tự Gemini đã sắp — prompt đã yêu cầu sắp mục gợi tò mò lên trước) và thêm 1 "slide"
    // ngắn ở cuối clip mời xem tiếp caption, thay vì để tràn/mất chữ không kiểm soát. Vì vậy caption
    // của Clip LUÔN được yêu cầu viết lại đầy đủ toàn bộ nội dung (xem weekly-plan.mjs) — có bị cắt bớt
    // trên thẻ chữ thì caption vẫn có sẵn nội dung trọn vẹn để người xem đọc tiếp.
    const MAX_CARD_H = 1920 - 160; // chừa lề trên/dưới tối thiểu 80px mỗi bên
    const MIN_FONT_SCALE = 0.6;
    let fontScale = 1;
    let titleSize, headingSize, detailSize, noteSize;
    let titleLines, itemBlocks, noteLines, titleBlockH, itemsBlockH, noteBlockH, cardH;
    let overflowed = false;
    for (;;) {
      titleSize = Math.round(50 * fontScale);
      headingSize = Math.round(38 * fontScale);
      detailSize = Math.round(31 * fontScale);
      noteSize = Math.round(29 * fontScale);

      titleLines = wrapClipText(cardTitle, charsPerLine(titleSize, contentWidth, BOLD_FACTOR));
      itemBlocks = (cardItems || []).map((it) => ({
        headingLines: wrapClipText(`✓ ${it.heading}`, charsPerLine(headingSize, contentWidth, BOLD_FACTOR)),
        detailLines: it.detail ? wrapClipText(it.detail, charsPerLine(detailSize, contentWidth, REG_FACTOR)) : [],
      }));
      noteLines = cardNote ? wrapClipText(cardNote, charsPerLine(noteSize, contentWidth - 60, REG_FACTOR)) : [];

      titleBlockH = titleLines.length * titleSize * lineGap;
      itemsBlockH = 0;
      for (const b of itemBlocks) {
        itemsBlockH += b.headingLines.length * headingSize * lineGap + 8;
        itemsBlockH += b.detailLines.length ? b.detailLines.length * detailSize * lineGap : 0;
        itemsBlockH += ITEM_GAP;
      }
      noteBlockH = noteLines.length ? noteLines.length * noteSize * lineGap + 50 : 0;
      cardH = Math.round(PAD_TOP + titleBlockH + GAP_TITLE_ITEMS + itemsBlockH + noteBlockH + PAD_BOTTOM);

      if (cardH <= MAX_CARD_H) break;
      if (fontScale <= MIN_FONT_SCALE) {
        overflowed = true;
        break;
      }
      fontScale = Math.round((fontScale - 0.1) * 10) / 10;
    }

    let droppedItemCount = 0;
    if (overflowed) {
      // "Nội dung dài": thay vì cố nhồi nhét càng nhiều mục càng tốt ở cỡ chữ nhỏ xíu (rối mắt, không
      // đẹp), CHỈ giữ TỐI ĐA 3 mục đầu tiên (đúng thứ tự Gemini đã sắp — gợi tò mò lên trước), phần
      // còn lại luôn có sẵn trong caption đầy đủ (câu mở đầu caption cũng gợi tò mò về ý cuối — xem
      // weekly-plan.mjs). Bỏ cardNote gốc (nhường chỗ cho slide 2). Vì chỉ còn tối đa 3 mục, chạy lại
      // vòng lặp thu cỡ chữ TỪ ĐẦU (scale=1) — gần như luôn ra cỡ chữ đẹp hơn hẳn so với nhồi nhét toàn
      // bộ nội dung ở cỡ tối thiểu.
      const cappedItems = (cardItems || []).slice(0, 3);
      droppedItemCount = (cardItems || []).length - cappedItems.length;

      fontScale = 1;
      for (;;) {
        titleSize = Math.round(50 * fontScale);
        headingSize = Math.round(38 * fontScale);
        detailSize = Math.round(31 * fontScale);

        titleLines = wrapClipText(cardTitle, charsPerLine(titleSize, contentWidth, BOLD_FACTOR));
        itemBlocks = cappedItems.map((it) => ({
          headingLines: wrapClipText(`✓ ${it.heading}`, charsPerLine(headingSize, contentWidth, BOLD_FACTOR)),
          detailLines: it.detail ? wrapClipText(it.detail, charsPerLine(detailSize, contentWidth, REG_FACTOR)) : [],
        }));

        titleBlockH = titleLines.length * titleSize * lineGap;
        itemsBlockH = 0;
        for (const b of itemBlocks) {
          itemsBlockH += b.headingLines.length * headingSize * lineGap + 8;
          itemsBlockH += b.detailLines.length ? b.detailLines.length * detailSize * lineGap : 0;
          itemsBlockH += ITEM_GAP;
        }
        cardH = Math.round(PAD_TOP + titleBlockH + GAP_TITLE_ITEMS + itemsBlockH + PAD_BOTTOM);

        if (cardH <= MAX_CARD_H || fontScale <= MIN_FONT_SCALE) break;
        fontScale = Math.round((fontScale - 0.1) * 10) / 10;
      }
      noteLines = [];
      noteBlockH = 0;
    }

    const cardX = Math.round((1080 - CARD_W) / 2);
    const cardY = Math.max(40, Math.round((1920 - cardH) / 2));

    // Nếu tràn: slide 2 ("đọc tiếp caption") chiếm 1 đoạn ngắn cuối clip, slide 1 (nội dung đã cắt)
    // chiếm phần còn lại. Không tràn: slide 1 hiển thị suốt clip như bình thường, không có slide 2.
    const SLIDE2_DURATION = overflowed ? Math.min(3.5, Math.max(2, durationSec * 0.25)) : 0;
    const slide1End = durationSec - SLIDE2_DURATION;
    if (overflowed) {
      console.warn(
        `   (Nội dung thẻ chữ dài hơn khung hình — chỉ giữ tối đa 3/${itemBlocks.length + droppedItemCount} mục đầu trên thẻ, thêm slide "đọc tiếp caption" ở ${SLIDE2_DURATION.toFixed(1)}s cuối clip. Câu gợi tò mò về ý cuối cùng nằm ở đầu caption (Gemini viết), không nằm trên clip. Caption cần có sẵn nội dung đầy đủ.)`
      );
    }

    let fileIdx = 0;
    async function textFile(content) {
      const p = path.join(dir, `txt${fileIdx++}.txt`);
      await writeFile(p, content, "utf8");
      return p;
    }

    let cursorY = cardY + PAD_TOP;
    const fps = 25;
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const filters = [];
    // x/y tính theo công thức căn giữa (thay vì mặc định neo góc trên-trái của zoompan) — để hiệu ứng
    // Ken Burns zoom đúng từ tâm khung hình, không trôi lệch dần về 1 góc theo thời gian. Quan trọng
    // với watermark logo dán giữa ảnh nền (xem overlayLogo position="center") — nếu không căn giữa ở
    // đây, watermark sẽ bị lệch khỏi tâm dần về cuối clip dù đã dán đúng giữa ảnh gốc.
    filters.push(
      `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=6,eq=brightness=-0.06,` +
        `zoompan=z='min(zoom+0.0006,1.15)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=1080x1920:fps=${fps}[bg]`
    );
    let last = "bg";

    // Suffix gắn vào cuối mọi filter thuộc "slide 1" — chỉ giới hạn thời gian hiển thị khi có slide 2
    // phía sau (trường hợp tràn nội dung); bình thường (không tràn) hiển thị suốt clip như trước giờ.
    const s1 = overflowed ? `:enable='between(t,0,${slide1End.toFixed(2)})'` : "";

    filters.push(`[${last}]drawbox=x=${cardX}:y=${cardY}:w=${CARD_W}:h=${cardH}:color=${colors.card}@0.97:t=fill${s1}[panel]`);
    last = "panel";

    const titleFile = await textFile(titleLines.join("\n"));
    filters.push(
      `[${last}]drawtext=fontfile=${CLIP_FONT_BOLD_PATH}:textfile=${titleFile}:fontcolor=${colors.heading}:` +
        `fontsize=${titleSize}:line_spacing=12:x=${cardX + PAD_X}:y=${cursorY}${s1}[t0]`
    );
    last = "t0";
    cursorY += titleBlockH + GAP_TITLE_ITEMS;

    for (let i = 0; i < itemBlocks.length; i++) {
      const b = itemBlocks[i];
      const hFile = await textFile(b.headingLines.join("\n"));
      filters.push(
        `[${last}]drawtext=fontfile=${CLIP_FONT_BOLD_PATH}:textfile=${hFile}:fontcolor=${colors.heading}:` +
          `fontsize=${headingSize}:line_spacing=8:x=${cardX + PAD_X}:y=${cursorY}${s1}[h${i}]`
      );
      last = `h${i}`;
      cursorY += b.headingLines.length * headingSize * lineGap + 8;

      if (b.detailLines.length) {
        const dFile = await textFile(b.detailLines.join("\n"));
        filters.push(
          `[${last}]drawtext=fontfile=${CLIP_FONT_REGULAR_PATH}:textfile=${dFile}:fontcolor=${colors.detail}:` +
            `fontsize=${detailSize}:line_spacing=8:x=${cardX + PAD_X}:y=${cursorY}${s1}[d${i}]`
        );
        last = `d${i}`;
        cursorY += b.detailLines.length * detailSize * lineGap;
      }
      cursorY += ITEM_GAP;
    }

    if (noteLines.length) {
      const noteBoxY = cursorY;
      const noteBoxH = noteBlockH - 10;
      filters.push(
        `[${last}]drawbox=x=${cardX + 40}:y=${noteBoxY}:w=${CARD_W - 80}:h=${noteBoxH}:color=${colors.heading}@0.10:t=fill${s1}[nbox]`
      );
      last = "nbox";
      const nFile = await textFile(noteLines.join("\n"));
      filters.push(
        `[${last}]drawtext=fontfile=${CLIP_FONT_BOLD_PATH}:textfile=${nFile}:fontcolor=${colors.heading}:` +
          `fontsize=${noteSize}:line_spacing=6:x=${cardX + 70}:y=${noteBoxY + 25}${s1}[vout]`
      );
      last = "vout";
    } else {
      filters.push(`[${last}]null[vout]`);
      last = "vout";
    }

    // ---- Slide 2 (chỉ có khi overflowed): card ngắn mời xem tiếp caption, hiện ở đoạn cuối clip, đè
    // lên đúng chỗ slide 1 vừa "tắt" (nhờ enable= của s1 kết thúc đúng lúc s2 bắt đầu).
    if (overflowed) {
      // LƯU Ý: không dùng emoji trong text vẽ bằng drawtext — font NotoSans không có glyph emoji màu,
      // ffmpeg sẽ vẽ ra ô vuông trống (tofu box) thay vì icon, đã test thấy lỗi này thực tế.
      const closeTitleLines = wrapClipText("CÒN TIẾP TRONG CAPTION", charsPerLine(headingSize, contentWidth, BOLD_FACTOR));
      // LƯU Ý: câu gợi tò mò ("phần quan trọng nhất là ý cuối cùng...") nằm ở CÂU MỞ ĐẦU của caption
      // (xem weekly-plan.mjs), KHÔNG đặt ở đây — slide 2 chỉ cần 1 lời mời ngắn gọn, trung lập.
      const closeBodyText = "Đọc trọn vẹn nội dung đầy đủ ở phần chú thích ngay bên dưới bài viết này nhé";
      const closeBodyLines = wrapClipText(closeBodyText, charsPerLine(detailSize, contentWidth, REG_FACTOR));
      const closeTitleH = closeTitleLines.length * headingSize * lineGap;
      const closeBodyH = closeBodyLines.length * detailSize * lineGap;
      const CLOSE_PAD = 70, CLOSE_GAP = 30;
      const closeCardH = Math.round(CLOSE_PAD * 2 + closeTitleH + CLOSE_GAP + closeBodyH);
      const closeCardY = Math.max(40, Math.round((1920 - closeCardH) / 2));
      const s2 = `:enable='between(t,${slide1End.toFixed(2)},${durationSec.toFixed(2)})'`;

      filters.push(`[${last}]drawbox=x=${cardX}:y=${closeCardY}:w=${CARD_W}:h=${closeCardH}:color=${colors.card}@0.97:t=fill${s2}[cpanel]`);
      last = "cpanel";

      const closeTitleFile = await textFile(closeTitleLines.join("\n"));
      let closeCursorY = closeCardY + CLOSE_PAD;
      filters.push(
        `[${last}]drawtext=fontfile=${CLIP_FONT_BOLD_PATH}:textfile=${closeTitleFile}:fontcolor=${colors.heading}:` +
          `fontsize=${headingSize}:line_spacing=10:x=${cardX + PAD_X}:y=${closeCursorY}${s2}[ct0]`
      );
      last = "ct0";
      closeCursorY += closeTitleH + CLOSE_GAP;

      const closeBodyFile = await textFile(closeBodyLines.join("\n"));
      filters.push(
        `[${last}]drawtext=fontfile=${CLIP_FONT_REGULAR_PATH}:textfile=${closeBodyFile}:fontcolor=${colors.detail}:` +
          `fontsize=${detailSize}:line_spacing=8:x=${cardX + PAD_X}:y=${closeCursorY}${s2}[vout]`
      );
      last = "vout";
    }

    // ---- Âm thanh: nhạc nền không lời luôn có (nếu tìm thấy file trong assets/music/), + giọng đọc
    // thật đè lên trên (ép âm lượng nhạc xuống thấp) nếu clip này thuộc nhóm có giọng đọc.
    // QUAN TRỌNG: phải xác định xong TOÀN BỘ input (kể cả track câm dự phòng) trước khi build outArgs,
    // vì outArgs sao chép mảng inputs tại đúng thời điểm gọi — sửa inputs sau đó sẽ không có tác dụng.
    const inputs = ["-loop", "1", "-i", imagePath];
    const audioParts = [];
    let audioInputIdx = 1;
    let musicLabel = null;
    let voiceLabel = null;

    const musicPath = await pickRandomMusicFile();
    if (musicPath) {
      inputs.push("-stream_loop", "-1", "-i", musicPath);
      const musicVol = voiceoverWavBuffer ? 0.12 : 0.55;
      audioParts.push(
        `[${audioInputIdx}:a]atrim=0:${durationSec.toFixed(2)},volume=${musicVol},` +
          `afade=t=out:st=${Math.max(0, durationSec - 1.5).toFixed(2)}:d=1.5[music]`
      );
      musicLabel = "music";
      audioInputIdx++;
    }

    if (voiceoverWavBuffer) {
      const voicePath = path.join(dir, "voice.wav");
      await writeFile(voicePath, voiceoverWavBuffer);
      inputs.push("-i", voicePath);
      // atrim + apad + afade: clip giờ tối đa 10s theo yêu cầu Âu Dương.
      // - atrim: nếu giọng đọc thực tế DÀI hơn durationSec (Gemini TTS không phải lúc nào cũng bám
      //   đúng số chữ đã yêu cầu), cắt bớt cho khớp — "-t" ở output cũng sẽ cắt cứng đúng lúc đó.
      // - apad=whole_dur: nếu giọng đọc NGẮN hơn durationSec (ví dụ script rất ngắn), đệm thêm khoảng
      //   lặng cho đủ đúng durationSec. QUAN TRỌNG: thiếu bước này, khi clip KHÔNG có nhạc nền (thư mục
      //   assets/music/ trống) thì audio track sẽ ngắn hơn durationSec, và cờ "-shortest" ở output sẽ
      //   cắt cả video theo đúng độ dài audio ngắn đó — clip xuất ra ngắn hơn dự tính mà không báo lỗi
      //   gì (đã phát hiện qua test thực tế). apad đảm bảo audio luôn dài đúng durationSec.
      // - afade: fade êm ngay trước điểm cắt, tránh tiếng bị ngắt đột ngột giữa từ nếu rơi vào trường
      //   hợp bị cắt ở atrim.
      audioParts.push(
        `[${audioInputIdx}:a]atrim=0:${durationSec.toFixed(2)},apad=whole_dur=${durationSec.toFixed(2)},volume=1.0,` +
          `afade=t=out:st=${Math.max(0, durationSec - 0.4).toFixed(2)}:d=0.4[voice]`
      );
      voiceLabel = "voice";
      audioInputIdx++;
    }

    let audioMapArg; // giá trị truyền thẳng cho "-map" của track audio cuối cùng
    if (musicLabel && voiceLabel) {
      audioParts.push(`[${musicLabel}][${voiceLabel}]amix=inputs=2:duration=first:dropout_transition=2[aout]`);
      audioMapArg = "[aout]";
    } else if (musicLabel) {
      audioMapArg = "[music]";
    } else if (voiceLabel) {
      audioMapArg = "[voice]";
    } else {
      // Chưa có nhạc lẫn giọng đọc (thư mục assets/music/ đang trống) — thêm 1 track câm để file vẫn
      // hợp lệ khi đăng lên Facebook (tránh lỗi "no audio stream"). Đây là input thô, map thẳng theo
      // số thứ tự input (không qua filter_complex nên không có ngoặc vuông).
      inputs.push("-f", "lavfi", "-t", durationSec.toFixed(2), "-i", "anullsrc=r=24000:cl=mono");
      audioMapArg = `${audioInputIdx}:a`;
      audioInputIdx++; // giữ đúng bất biến: audioInputIdx luôn = chỉ số input tiếp theo còn trống
    }

    // ---- Watermark logo to, mờ, đè lên KHUNG HÌNH CUỐI CÙNG (sau khi đã ghép nền + thẻ chữ) — CỐ Ý
    // đặt ở bước này thay vì dán thẳng lên ảnh nền thô, vì nếu dán trước thì watermark sẽ bị chính
    // gblur/darken của nền (Ken Burns) làm mờ theo và có thể bị thẻ chữ che mất — đã test thực tế thấy
    // rõ (dòng chữ nhỏ trong logo gần như không đọc được). Đặt ở đây thì watermark luôn nét 100%, luôn
    // hiện rõ suốt cả clip, đúng mục đích chống ăn cắp nội dung.
    const bgLuma = await getAverageLuma(imagePath);
    const clipLogoPath = await pickLogoPath(bgLuma);
    if (clipLogoPath) {
      const wmW = Math.round(1080 * 0.45);
      const wmH = Math.round(wmW / LOGO_ASPECT_RATIO);
      const wmX = Math.round((1080 - wmW) / 2);
      const wmY = Math.round((1920 - wmH) / 2);
      const logoInputIdx = audioInputIdx; // chỉ số input tiếp theo còn trống, tính đúng sau khối audio ở trên
      inputs.push("-i", clipLogoPath);
      filters.push(`[${logoInputIdx}:v]scale=${wmW}:${wmH},format=rgba,colorchannelmixer=aa=0.35[wm]`);
      filters.push(`[${last}][wm]overlay=${wmX}:${wmY}[final]`);
      last = "final";
    }

    const allFilters = [...filters, ...audioParts].join(";");
    const outArgs = [
      "-y",
      ...inputs,
      "-filter_complex", allFilters,
      "-map", `[${last}]`,
      "-map", audioMapArg,
      "-t", durationSec.toFixed(2),
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-shortest",
      outputPath,
    ];
    await execFileAsync("ffmpeg", outArgs, { maxBuffer: 1024 * 1024 * 100 });
    return await readFile(outputPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
