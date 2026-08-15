// Agent 1/3: RESEARCH-LISTEN (chạy hàng ngày)
//
// Việc này làm:
// 1. Lấy danh sách từ khóa đang xu hướng tìm kiếm tại Việt Nam hôm nay (Google Trends, RSS công khai).
// 2. Dùng Gemini + Google Search grounding để tìm tin tức mới về kỳ thi THPT/tuyển sinh và
//    thị trường lao động thanh niên tại Việt Nam trong ~14 ngày gần nhất — ưu tiên chủ đề trùng/liên
//    quan đến các từ khóa xu hướng ở bước 1 để nội dung bám sát nhu cầu tìm kiếm thật, không tự nghĩ ra.
// 3. Đọc bình luận gần đây trên các bài đăng của Facebook Page để nắm mối quan tâm thật của phụ huynh.
// 4. Ghi các "sự thật" mới tìm được vào ngân hàng sự thật trong Notion, ở trạng thái "Nháp",
//    CHƯA gán "Loại chất liệu" cho phần từ bình luận (cần Âu Dương tự phân loại), còn phần từ
//    tin tức thị trường lao động thì tự gán "Thực trạng xã hội" vì đây gần như luôn là dạng số liệu/thời sự.
// 5. KHÔNG bao giờ tự đăng bài — chỉ nạp thêm nguyên liệu. Việc dùng nguyên liệu này vẫn phải
//    qua đúng vòng duyệt tuần (weekly-plan + Âu Dương duyệt trên Notion).

import {
  requireEnv,
  optionalEnv,
  geminiGenerateText,
  extractJson,
  notionQueryDataSource,
  notionCreatePage,
  notionTitleProp,
  notionRichTextProp,
  notionSelectProp,
  notionNumberProp,
  notionUrlProp,
  getTitleText,
  fbGetRecentComments,
  fetchGoogleTrendsVN,
} from "./lib.mjs";

const NOTION_FACTS_DATA_SOURCE_ID = optionalEnv(
  "NOTION_FACTS_DATA_SOURCE_ID",
  "3b857548-0c6a-8049-a4ad-000bb01239c3"
);

async function main() {
  console.log("1. Lấy danh sách chủ đề đã có trong ngân hàng sự thật để tránh trùng lặp...");
  const existingTitles = await getExistingTitles();
  console.log(`   -> Đã có ${existingTitles.length} chủ đề.`);

  console.log("2. Lấy từ khóa đang xu hướng tại Việt Nam hôm nay (Google Trends)...");
  let trendingTopics = [];
  try {
    trendingTopics = await fetchGoogleTrendsVN({ maxTopics: 20 });
    console.log(`   -> Lấy được ${trendingTopics.length} từ khóa xu hướng.`);
  } catch (err) {
    console.warn(`   (Bỏ qua bước lấy Google Trends — lỗi: ${err.message})`);
  }

  console.log("3. Tìm tin tức mới về THPT/tuyển sinh & thị trường lao động (Gemini + Google Search)...");
  const newsFacts = await findFreshMarketFacts(existingTitles, trendingTopics);
  console.log(`   -> Tìm được ${newsFacts.length} sự thật mới từ tin tức.`);

  console.log("4. Đọc bình luận gần đây trên Facebook Page để tìm mối quan tâm thật của phụ huynh...");
  let cskhFacts = [];
  try {
    const comments = await fbGetRecentComments({ maxPosts: 10, maxCommentsPerPost: 20 });
    console.log(`   -> Đọc được ${comments.length} bình luận.`);
    if (comments.length > 0) {
      cskhFacts = await summarizeCommentsIntoFacts(comments);
      console.log(`   -> Rút ra ${cskhFacts.length} chất liệu từ bình luận.`);
    }
  } catch (err) {
    console.warn(`   (Bỏ qua bước đọc bình luận Facebook — lỗi: ${err.message})`);
  }

  const allNewFacts = [...newsFacts, ...cskhFacts];
  if (allNewFacts.length === 0) {
    console.log("Không có chất liệu mới nào để thêm hôm nay. Dừng lại.");
    return;
  }

  console.log(`5. Ghi ${allNewFacts.length} chất liệu mới vào Notion...`);
  for (const fact of allNewFacts) {
    await writeFactToNotion(fact);
    console.log(`   -> Đã ghi: "${fact.title}"`);
  }

  console.log("Hoàn tất. Nhắc: các chất liệu này ở trạng thái Nháp, cần chờ vòng lên kế hoạch tuần mới được dùng.");
}

async function getExistingTitles() {
  const data = await notionQueryDataSource(NOTION_FACTS_DATA_SOURCE_ID, {
    page_size: 100,
  });
  return (data.results || []).map((page) => getTitleText(page.properties["Chủ đề / Câu chuyện"]));
}

async function findFreshMarketFacts(existingTitles, trendingTopics = []) {
  const trendingSection =
    trendingTopics.length > 0
      ? `\nDưới đây là các từ khóa đang được tìm kiếm nhiều nhất tại Việt Nam HÔM NAY (Google Trends, xếp theo độ hot giảm dần):\n${trendingTopics
          .map((t) => `- ${t}`)
          .join("\n")}\n\nƯU TIÊN tìm chủ đề trùng hoặc liên quan (kể cả gián tiếp) đến các từ khóa xu hướng này trước, để nội dung bám sát đúng điều phụ huynh/xã hội đang thực sự quan tâm ngay lúc này, thay vì tự nghĩ ra chủ đề chung chung. Nếu không có từ khóa nào liên quan đến 2 chủ đề bên dưới, vẫn tìm tin tức mới bình thường theo 2 chủ đề đó — KHÔNG gượng ép liên hệ chủ đề không liên quan.\n`
      : "";

  const prompt = `Bạn là trợ lý nghiên cứu cho một trang Facebook công ty tên Tiara Edu, chuyên về định hướng nghề nghiệp cho học sinh 15-18 tuổi tại Việt Nam. Hãy dùng công cụ tìm kiếm để tìm các tin tức, số liệu THẬT, MỚI (trong khoảng 14 ngày gần đây tính từ hôm nay) thuộc 1 trong 2 chủ đề:
1. Kỳ thi THPT / thay đổi quy chế tuyển sinh đại học tại Việt Nam.
2. Thị trường lao động thanh niên / tình trạng thất nghiệp sau tốt nghiệp / khoảng cách đào tạo - nhu cầu doanh nghiệp tại Việt Nam.
${trendingSection}
Các chủ đề đã có sẵn trong ngân hàng chất liệu (KHÔNG lặp lại các chủ đề gần giống các chủ đề sau):
${existingTitles.map((t) => `- ${t}`).join("\n")}

Chỉ lấy thông tin có nguồn thật, có URL cụ thể (báo chí, cơ quan nhà nước, tổ chức uy tín) — KHÔNG bịa số liệu. Nếu không tìm được gì thật sự mới, trả về mảng rỗng [].

Trả về ĐÚNG một mảng JSON (không kèm giải thích gì khác), mỗi phần tử có dạng:
{
  "title": "tên chủ đề/câu chuyện ngắn gọn",
  "misconception": "ngộ nhận phổ biến của phụ huynh liên quan đến chủ đề này",
  "truth": "sự thật / số liệu / cơ chế thật, phải trích số liệu cụ thể nếu có",
  "newAngle": "góc nhìn mới có thể gợi ra cho phụ huynh từ sự thật này",
  "sourceUrl": "URL nguồn thật"
}
Tối đa 3 phần tử. Nếu không chắc chắn về một số liệu, không đưa số liệu đó vào.`;

  // LƯU Ý (thêm 15/8): sau khi sửa geminiGenerateText trong lib.mjs để NÉM LỖI rõ ràng khi Gemini bị
  // cắt ngang giữa chừng (finishReason != STOP) thay vì âm thầm trả về text dở dang, cần bọc try/catch
  // ngay tại đây — nếu không, 1 lần bị cắt ngang ở bước tìm chất liệu mới (rất có thể xảy ra vì dùng
  // Google Search grounding, phản hồi có thể dài) sẽ làm crash toàn bộ script research-listen hôm đó
  // (main() không có try/catch riêng, lỗi ném ra sẽ làm cả ngày không ghi được chất liệu nào). Xử lý
  // giống hệt cách xử lý lỗi parse JSON bên dưới: log cảnh báo rồi bỏ qua, để phần còn lại của script
  // (đọc bình luận Facebook) vẫn chạy bình thường.
  let text;
  try {
    ({ text } = await geminiGenerateText(prompt, { useSearchGrounding: true }));
  } catch (err) {
    console.warn("   (Gemini lỗi khi tìm chất liệu mới, bỏ qua bước này): " + err.message);
    return [];
  }
  let parsed;
  try {
    parsed = extractJson(text);
  } catch (err) {
    console.warn("   (Không parse được JSON từ Gemini, bỏ qua bước này): " + err.message);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((f) => f && f.title && f.truth && f.sourceUrl)
    .map((f) => ({
      title: f.title,
      misconception: f.misconception || "",
      truth: f.truth,
      newAngle: f.newAngle || "",
      sourceUrl: f.sourceUrl,
      loaiChatLieu: "Thực trạng xã hội",
      nguonChatLieu: "Research agent",
    }));
}

async function summarizeCommentsIntoFacts(comments) {
  const sample = comments.slice(0, 150).join("\n---\n");
  const prompt = `Đây là các bình luận thật của phụ huynh trên trang Facebook Tiara Edu (định hướng nghề nghiệp cho con 15-18 tuổi). Hãy đọc và rút ra tối đa 3 mối quan tâm/băn khoăn/ngộ nhận LẶP LẠI NHIỀU LẦN nhất, giữ ẩn danh hoàn toàn (không trích tên, không trích chi tiết nhận dạng cá nhân, chỉ nêu chủ đề chung).

Bình luận:
${sample}

Trả về ĐÚNG một mảng JSON (không giải thích thêm), mỗi phần tử:
{
  "title": "tên chủ đề ngắn gọn rút ra từ mối quan tâm này",
  "misconception": "ngộ nhận/băn khoăn phổ biến thấy được từ bình luận (ẩn danh, không trích nguyên văn)",
  "truth": "góc nhìn/sự thật Tiara Edu muốn làm rõ về mối quan tâm này",
  "newAngle": "góc nhìn mới có thể khai thác thành nội dung"
}
Nếu không có bình luận nào đáng chú ý hoặc số lượng bình luận quá ít để rút ra pattern đáng tin, trả về mảng rỗng [].`;

  // Xem ghi chú 15/8 ở findFreshMarketFacts() phía trên — lý do cần bọc try/catch riêng quanh
  // geminiGenerateText thay vì chỉ bọc quanh extractJson.
  let text;
  try {
    ({ text } = await geminiGenerateText(prompt));
  } catch (err) {
    console.warn("   (Gemini lỗi khi tóm tắt bình luận CSKH, bỏ qua): " + err.message);
    return [];
  }
  let parsed;
  try {
    parsed = extractJson(text);
  } catch (err) {
    console.warn("   (Không parse được JSON từ Gemini cho phần CSKH, bỏ qua): " + err.message);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((f) => f && f.title && f.truth)
    .map((f) => ({
      title: f.title,
      misconception: f.misconception || "",
      truth: f.truth,
      newAngle: f.newAngle || "",
      sourceUrl: "",
      loaiChatLieu: "", // để trống — Âu Dương tự phân loại vì chất liệu CSKH cần đọc kỹ hơn
      nguonChatLieu: "CSKH - bình luận Page",
    }));
}

async function writeFactToNotion(fact) {
  const properties = {
    "Chủ đề / Câu chuyện": notionTitleProp(fact.title),
    "Ngộ nhận phổ biến của cha mẹ": notionRichTextProp(fact.misconception),
    "Sự thật / Cơ chế thật": notionRichTextProp(fact.truth),
    "Góc nhìn mới gợi ra": notionRichTextProp(fact.newAngle),
    "Số lần đã dùng": notionNumberProp(0),
    "Trạng thái": notionSelectProp("Nháp"),
    "Nguồn chất liệu": notionSelectProp(fact.nguonChatLieu),
  };
  if (fact.loaiChatLieu) properties["Loại chất liệu"] = notionSelectProp(fact.loaiChatLieu);
  if (fact.sourceUrl) properties["Nguồn tham khảo"] = notionUrlProp(fact.sourceUrl);

  await notionCreatePage({ parentDataSourceId: NOTION_FACTS_DATA_SOURCE_ID, properties });
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
