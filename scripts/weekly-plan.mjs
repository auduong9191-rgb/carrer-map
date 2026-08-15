// Agent 2/3: WEEKLY-PLAN (chạy 1 lần/tuần, khuyên nên đặt tối Chủ nhật hoặc sáng sớm Thứ 2)
//
// Việc này làm:
// 1. Lấy chất liệu từ ngân hàng sự thật trong Notion, ưu tiên chất liệu ít dùng nhất.
// 2. Đọc database "Cấu hình nội dung tuần" trên Notion (1 dòng "Cấu hình hiện tại" Âu Dương tự sửa
//    trước mỗi tuần) — mục tiêu/chủ đề trọng tâm, độ dài caption mong muốn, tỷ lệ Bài viết+ảnh vs
//    Clip mỗi ngày, tông giọng nhấn mạnh thêm. Để trống bất kỳ ô nào = giữ mặc định hiện tại (3 bài
//    viết + 2 clip/ngày, caption 300-500 chữ, văn phong mặc định). Xem loadWeeklyConfig().
// 3. Ghép thành slot cho cả tuần (mặc định 5 bài/ngày x 7 ngày = 35 slot) — mặc định luôn tính từ
//    thứ Hai kế tiếp. Có thể ghi đè bằng biến môi trường/secret PLAN_START_DATE (dạng YYYY-MM-DD)
//    và PLAN_NUM_DAYS (số ngày, mặc định 7) khi cần chạy tay 1 đợt bổ sung ngoài lịch bình thường
//    (ví dụ lấp khoảng trống vài ngày còn lại của tuần hiện tại).
//    mỗi bài LUÔN mở đầu bằng 1 chất liệu "Thực trạng xã hội", rồi rẽ nhánh luân phiên
//    "Triết lý/Tư duy" hoặc "Quan điểm thật", thỉnh thoảng chèn thêm 1 chất liệu "Cá nhân"
//    làm dẫn chứng phụ (khoảng 1/5 số bài, đúng tinh thần "không quá 20%").
// 4. Dùng Gemini viết caption nháp + prompt ảnh/clip cho từng slot, đúng văn phong Tiara Edu (có
//    thêm định hướng/tông giọng riêng của tuần này nếu Âu Dương có điền ở bước 2).
// 5. Ghi toàn bộ các dòng vào database "Kế hoạch tuần" trên Notion, trạng thái "Chờ duyệt".
// 6. Tăng "Số lần đã dùng" của các chất liệu đã dùng trong tuần này.
//
// QUAN TRỌNG: Script này KHÔNG tạo ảnh/video thật và KHÔNG đăng bài — chỉ ra bản nháp để
// Âu Dương duyệt trên Notion. Việc tạo media + đăng bài thật sự nằm ở daily-publish.mjs,
// và chỉ chạy cho dòng nào đã được đổi Trạng thái thành "Đã duyệt".
//
// LƯU Ý VỀ TỶ LỆ BÀI VIẾT/CLIP: khung giờ đăng thật sự vẫn cố định đúng 5 lần/ngày (khớp 5 cron
// trong .github/workflows/daily-publish.yml) — cấu hình tuần chỉ đổi được LOẠI bài ở mỗi khung giờ
// đó, không đổi được SỐ LẦN đăng/ngày (muốn đổi số lần thật sự phải sửa thêm file workflow đó).

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  optionalEnv,
  geminiGenerateText,
  extractJson,
  looksCompleteCaption,
  MANUAL_REVIEW_MARKER,
  notionQueryDataSource,
  notionCreatePage,
  notionUpdatePage,
  notionTitleProp,
  notionRichTextProp,
  notionSelectProp,
  notionNumberProp,
  notionDateProp,
  getTitleText,
  getRichText,
  getSelectName,
  getNumber,
  getUrl,
  nowVietnam,
  isoDateVietnam,
  buildClipSpecText,
} from "./lib.mjs";

// Trong 14 slot Clip/tuần (2 slot/ngày x 7 ngày), chỉ đúng số lượng này có giọng đọc thật (Gemini
// TTS) — còn lại là "clip chạy chữ" thuần (thẻ chữ + nhạc nền không lời). Đổi số này nếu muốn tỉ lệ
// khác; xem README mục "Clip chạy chữ" để biết vì sao chỉ nên dùng giọng đọc cho một phần nhỏ.
const VOICEOVER_CLIPS_PER_WEEK = 2;

// Thêm 15/8, sau khi phát hiện bài đăng thật bị cụt ngang (không CTA/kết bài) do Gemini thỉnh thoảng
// bị cắt giữa chừng và code cũ âm thầm lưu nguyên phần dở dang đó làm caption cuối cùng. Số lần thử
// lại tối đa cho mỗi bài trước khi chịu thua và đánh dấu rõ để Âu Dương tự viết tay — xem draftSlotContent().
const MAX_CAPTION_ATTEMPTS = 3;
// MANUAL_REVIEW_MARKER giờ import từ lib.mjs (dùng chung với daily-publish.mjs — xem đó để biết vì
// sao cần chung 1 hằng số thay vì khai báo riêng ở mỗi file).

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const NOTION_FACTS_DATA_SOURCE_ID = optionalEnv(
  "NOTION_FACTS_DATA_SOURCE_ID",
  "3b857548-0c6a-8049-a4ad-000bb01239c3"
);
const NOTION_WEEKLY_DATA_SOURCE_ID = optionalEnv(
  "NOTION_WEEKLY_DATA_SOURCE_ID",
  "da99a41a-e869-4bdd-b53a-d486bf70c76f"
);
// Database "Cấu hình nội dung tuần" — 1 dòng duy nhất ("Cấu hình hiện tại") mà Âu Dương tự sửa trước
// mỗi lần chạy tuần mới: mục tiêu/chủ đề trọng tâm, độ dài caption mong muốn, tỷ lệ Bài viết+ảnh vs
// Clip, tông giọng nhấn mạnh thêm. Để trống bất kỳ ô nào = giữ nguyên hành vi mặc định. Xem loadWeeklyConfig().
const NOTION_WEEKLY_CONFIG_DATA_SOURCE_ID = optionalEnv(
  "NOTION_WEEKLY_CONFIG_DATA_SOURCE_ID",
  "2d68bf09-2a11-4955-8f67-8b5b482270a4"
);

// Khung giờ đăng CỐ ĐỊNH — PHẢI khớp đúng 5 cron trong .github/workflows/daily-publish.yml (07:00,
// 11:30, 17:00, 20:00, 21:30 giờ VN). KHÔNG tự đổi được qua cấu hình tuần vì đó là hạ tầng chạy tự
// động thật sự — muốn đổi SỐ LẦN đăng/ngày thì phải sửa thêm file workflow đó (thêm/bớt cron), không
// chỉ riêng script này. Cấu hình tuần chỉ đổi được TỶ LỆ Bài viết+ảnh so với Clip trong đúng 5 khung
// giờ có sẵn này.
const FIXED_DAILY_TIMES = ["07:00", "11:30", "17:00", "20:00", "21:30"];

async function main() {
  console.log("1. Đọc văn phong Tiara Edu...");
  const styleGuide = await readFile(path.join(__dirname, "writing-style.md"), "utf8");
  const imageStyleGuide = await readFile(path.join(__dirname, "image-style.md"), "utf8");

  console.log("2. Lấy chất liệu từ ngân hàng sự thật trong Notion...");
  const pools = await loadFactPools();
  console.log(
    `   -> Thực trạng xã hội: ${pools.thucTrang.length} | Triết lý/Tư duy: ${pools.trietLy.length} | Quan điểm thật: ${pools.quanDiem.length} | Cá nhân: ${pools.caNhan.length}`
  );
  if (pools.thucTrang.length === 0) {
    console.error("Không có chất liệu 'Thực trạng xã hội' nào — đây là phần bắt buộc mở đầu mọi bài. Dừng lại, cần bổ sung Notion trước.");
    process.exit(1);
  }

  console.log("2b. Đọc cấu hình nội dung tuần này (database 'Cấu hình nội dung tuần' trên Notion)...");
  const weeklyConfig = await loadWeeklyConfig();
  console.log(
    `   -> Tỷ lệ: ${weeklyConfig.soBaiVietMoiNgay} Bài viết+ảnh + ${weeklyConfig.soClipMoiNgay} Clip/ngày | Độ dài caption: ${weeklyConfig.doDaiCaption || "(mặc định 300-500 chữ)"} | Mục tiêu tuần: ${weeklyConfig.mucTieu || "(không có, xoay vòng chất liệu bình thường)"} | Tông giọng thêm: ${weeklyConfig.tongGiong || "(không có, giữ văn phong mặc định)"}`
  );
  const dailySlotDefs = buildDailySlots(weeklyConfig.soBaiVietMoiNgay, weeklyConfig.soClipMoiNgay);

  // Cho phép ghi đè ngày bắt đầu + số ngày qua biến môi trường (dùng khi cần chạy tay 1 đợt
  // "bổ sung" ngoài lịch bình thường — ví dụ lấp khoảng trống vài ngày còn lại của tuần hiện tại
  // trước khi lịch Chủ nhật tự động bắt đầu. Không set thì giữ nguyên hành vi mặc định: luôn nhảy
  // sang thứ Hai tuần kế tiếp, tạo đủ 7 ngày.
  const overrideStartDate = optionalEnv("PLAN_START_DATE", "");
  const numDays = parseInt(optionalEnv("PLAN_NUM_DAYS", "7"), 10) || 7;
  const weekStart = overrideStartDate ? new Date(`${overrideStartDate}T00:00:00.000Z`) : getWeekStart(nowVietnam());
  console.log(
    `3. Lên kế hoạch cho ${numDays} ngày bắt đầu từ ${isoDateVietnam(weekStart)}${overrideStartDate ? " (đợt bổ sung, ngày do bạn chỉ định)" : ""}...`
  );

  const usedFactPageIds = new Map(); // pageId -> số lần dùng thêm trong tuần này
  const slots = [];
  let globalIndex = 0;
  for (let day = 0; day < numDays; day++) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + day);
    const dateStr = isoDateVietnam(date);

    for (const slotDef of dailySlotDefs) {
      const thucTrangFact = pickFromPool(pools.thucTrang, usedFactPageIds);
      const branchPool = globalIndex % 2 === 0 ? pools.trietLy : pools.quanDiem;
      const branchLabel = globalIndex % 2 === 0 ? "Triết lý/Tư duy" : "Quan điểm thật";
      const branchFact = branchPool.length > 0 ? pickFromPool(branchPool, usedFactPageIds) : null;
      const personalFact = globalIndex % 5 === 0 && pools.caNhan.length > 0 ? pickFromPool(pools.caNhan, usedFactPageIds) : null;

      slots.push({
        dateStr,
        time: slotDef.time,
        loai: slotDef.loai,
        thucTrangFact,
        branchFact,
        branchLabel,
        personalFact,
      });
      globalIndex++;
    }
  }

  // Trong các slot "Clip" của tuần này, chọn đúng VOICEOVER_CLIPS_PER_WEEK slot có giọng đọc thật —
  // dàn đều ra chứ không dồn liền nhau, để không có 2 ngày gần nhau cùng có giọng đọc.
  const clipIndices = slots.map((s, i) => (s.loai === "Clip" ? i : -1)).filter((i) => i !== -1);
  const voiceoverSlotIndices = new Set();
  if (clipIndices.length > 0) {
    const n = Math.min(VOICEOVER_CLIPS_PER_WEEK, clipIndices.length);
    for (let k = 0; k < n; k++) {
      const pos = Math.round((k * clipIndices.length) / n);
      voiceoverSlotIndices.add(clipIndices[Math.min(pos, clipIndices.length - 1)]);
    }
  }
  slots.forEach((s, i) => {
    s.hasVoiceover = s.loai === "Clip" && voiceoverSlotIndices.has(i);
  });
  console.log(
    `   -> ${clipIndices.length} slot Clip trong tuần, ${voiceoverSlotIndices.size} slot có giọng đọc thật (còn lại chạy chữ, nhạc nền không lời).`
  );

  console.log(`4. Viết caption + nội dung ảnh/clip cho ${slots.length} bài bằng Gemini (có thể mất vài phút)...`);
  let done = 0;
  for (const slot of slots) {
    const draft = await draftSlotContent(slot, styleGuide, imageStyleGuide, weeklyConfig);
    slot.caption = draft.caption;
    slot.mediaPrompt = draft.mediaPrompt;
    slot.visualStyle = draft.visualStyle;
    slot.needsManualReview = !!draft.needsManualReview;
    done++;
    if (done % 5 === 0) console.log(`   -> Đã viết ${done}/${slots.length} bài...`);
  }

  console.log("5. Ghi kế hoạch tuần vào Notion...");
  for (const slot of slots) {
    await writeSlotToNotion(slot);
  }

  console.log("6. Cập nhật 'Số lần đã dùng' cho các chất liệu đã dùng trong tuần này...");
  for (const [pageId, extraUses] of usedFactPageIds.entries()) {
    const currentCount = pools.allByPageId.get(pageId)?.soLanDaDung ?? 0;
    await notionUpdatePage(pageId, { "Số lần đã dùng": notionNumberProp(currentCount + extraUses) });
  }

  const manualReviewCount = slots.filter((s) => s.needsManualReview).length;
  console.log(
    `Hoàn tất. Đã tạo ${slots.length} dòng "Chờ duyệt" trong database Kế hoạch tuần — vào Notion để đọc, sửa, và đổi Trạng thái thành "Đã duyệt" cho từng dòng muốn cho đăng.`
  );
  if (manualReviewCount > 0) {
    console.warn(
      `   -> CẢNH BÁO: ${manualReviewCount}/${slots.length} dòng Gemini không viết được caption hoàn chỉnh sau ${MAX_CAPTION_ATTEMPTS} lần thử — tiêu đề các dòng này bắt đầu bằng "${MANUAL_REVIEW_MARKER}", tuyệt đối KHÔNG duyệt các dòng này trước khi tự viết lại caption thủ công.`
    );
  }
}

// Đọc dòng "Cấu hình hiện tại" trong database "Cấu hình nội dung tuần" trên Notion — Âu Dương tự sửa
// trực tiếp trước mỗi lần chạy tuần mới. Bất kỳ ô nào để trống (hoặc cả database lỗi/không đọc được)
// đều rơi về giá trị mặc định hiện tại, KHÔNG bao giờ làm dừng cả quá trình lên kế hoạch tuần vì đây
// chỉ là cấu hình tham khảo thêm, không phải chất liệu bắt buộc.
async function loadWeeklyConfig() {
  const defaults = {
    mucTieu: "",
    doDaiCaption: "",
    soBaiVietMoiNgay: 3,
    soClipMoiNgay: 2,
    tongGiong: "",
  };
  try {
    const data = await notionQueryDataSource(NOTION_WEEKLY_CONFIG_DATA_SOURCE_ID, { page_size: 1 });
    const page = (data.results || [])[0];
    if (!page) {
      console.log('   -> Không tìm thấy dòng cấu hình nào trong database "Cấu hình nội dung tuần" — dùng mặc định.');
      return defaults;
    }
    const props = page.properties;
    const soBaiVietMoiNgay = getNumber(props["Số Bài viết + ảnh mỗi ngày"]);
    const soClipMoiNgay = getNumber(props["Số Clip mỗi ngày"]);
    // Cả 2 ô số đều = 0 (rỗng) nghĩa là Âu Dương chưa đụng tới — dùng mặc định 3+2. Nếu chỉ 1 trong 2
    // ô = 0 thì coi là cố ý (ví dụ muốn 0 Clip tuần này), vẫn tôn trọng giá trị đó.
    const dungMacDinhTyLe = soBaiVietMoiNgay === 0 && soClipMoiNgay === 0;
    return {
      mucTieu: getRichText(props["Mục tiêu / chủ đề trọng tâm tuần này"]) || defaults.mucTieu,
      doDaiCaption: getRichText(props["Độ dài caption mong muốn"]) || defaults.doDaiCaption,
      soBaiVietMoiNgay: dungMacDinhTyLe ? defaults.soBaiVietMoiNgay : soBaiVietMoiNgay,
      soClipMoiNgay: dungMacDinhTyLe ? defaults.soClipMoiNgay : soClipMoiNgay,
      tongGiong: getRichText(props["Tông giọng / phong cách nhấn mạnh"]) || defaults.tongGiong,
    };
  } catch (err) {
    console.warn(`   -> Không đọc được database "Cấu hình nội dung tuần" (${err.message}), dùng mặc định.`);
    return defaults;
  }
}

// Gán loại bài (Bài viết + ảnh / Clip) cho đúng 5 khung giờ CỐ ĐỊNH (FIXED_DAILY_TIMES), theo tỷ lệ
// đã cấu hình — rải đều bằng thuật toán kiểu Bresenham (không dồn cùng loại liền nhau khi có thể).
// LƯU Ý: khung giờ KHÔNG đổi được vì phải khớp đúng cron thật trong daily-publish.yml — chỉ tỷ lệ
// loại bài trong 5 khung đó là đổi được. Nếu tổng số bạn nhập ≠ 5, tự động co giãn tỷ lệ về đúng tổng
// 5 (giữ đúng tỷ lệ tương đối) và cảnh báo rõ, để không tạo ra dòng nào không bao giờ có cron chạy tới.
function buildDailySlots(numBaiVietMoiNgay, numClipMoiNgay) {
  let numBai = numBaiVietMoiNgay;
  let numClip = numClipMoiNgay;
  const total = numBai + numClip;
  if (total !== FIXED_DAILY_TIMES.length) {
    console.warn(
      `   -> CẢNH BÁO: cấu hình tuần đặt ${numBai} Bài viết+ảnh + ${numClip} Clip = ${total} bài/ngày, nhưng daily-publish.yml chỉ chạy đúng ${FIXED_DAILY_TIMES.length} lần/ngày cố định (${FIXED_DAILY_TIMES.join(", ")}). Tự động co giãn tỷ lệ về đúng tổng ${FIXED_DAILY_TIMES.length} bài/ngày để không có dòng nào bị bỏ quên (không bao giờ có cron đăng). Muốn đổi SỐ LẦN đăng/ngày thật sự thì cần sửa thêm cron trong .github/workflows/daily-publish.yml — báo Claude nếu muốn làm việc đó.`
    );
    const ratio = total > 0 ? numClip / total : numClip > 0 ? 1 : 0;
    numClip = Math.round(FIXED_DAILY_TIMES.length * ratio);
    numBai = FIXED_DAILY_TIMES.length - numClip;
  }
  const slots = [];
  let clipSoFar = 0;
  for (let i = 0; i < FIXED_DAILY_TIMES.length; i++) {
    const shouldBeClip = Math.floor(((i + 1) * numClip) / FIXED_DAILY_TIMES.length) > clipSoFar;
    if (shouldBeClip) clipSoFar++;
    slots.push({ time: FIXED_DAILY_TIMES[i], loai: shouldBeClip ? "Clip" : "Bài viết + ảnh" });
  }
  return slots;
}

function getWeekStart(now) {
  const day = now.getDay(); // 0 = Chủ nhật, 1 = Thứ 2, ...
  let diff;
  if (day === 1) diff = 0;
  else if (day === 0) diff = 1;
  else diff = 8 - day;
  const res = new Date(now);
  res.setDate(res.getDate() + diff);
  res.setHours(0, 0, 0, 0);
  return res;
}

async function loadFactPools() {
  const data = await notionQueryDataSource(NOTION_FACTS_DATA_SOURCE_ID, { page_size: 100 });
  const results = data.results || [];

  const allByPageId = new Map();
  const byCategory = { "Thực trạng xã hội": [], "Triết lý/Tư duy": [], "Quan điểm thật": [], "Cá nhân (dẫn chứng phụ)": [] };

  for (const page of results) {
    const props = page.properties;
    const fact = {
      pageId: page.id,
      title: getTitleText(props["Chủ đề / Câu chuyện"]),
      ngoNhan: getRichText(props["Ngộ nhận phổ biến của cha mẹ"]),
      suThat: getRichText(props["Sự thật / Cơ chế thật"]),
      gocNhinMoi: getRichText(props["Góc nhìn mới gợi ra"]),
      chatLieuThat: getRichText(props["Chất liệu thật dùng"]),
      // Thêm 15/8: trước đây field này có sẵn trong Notion (research-listen.mjs đã ghi từ lâu) nhưng
      // KHÔNG được đọc ra ở đây — nghĩa là caption sinh ra chưa bao giờ có URL nguồn thật để trích dẫn,
      // dù chất liệu có số liệu thật đằng sau. Đọc thêm để prompt viết caption có thể trích nguồn rõ ràng
      // thay vì nói chung chung "theo khảo sát"/"theo thống kê" mà không ai kiểm chứng được.
      sourceUrl: getUrl(props["Nguồn tham khảo"]),
      loai: getSelectName(props["Loại chất liệu"]),
      soLanDaDung: getNumber(props["Số lần đã dùng"]),
      diemHieuQua: getNumber(props["Điểm hiệu quả (click TB)"]), // do weekly-report ghi ngược lại, 0 nếu chưa có dữ liệu
    };
    allByPageId.set(fact.pageId, fact);
    if (byCategory[fact.loai]) byCategory[fact.loai].push(fact);
  }

  // Ưu tiên chất liệu ít dùng nhất, NHƯNG chất liệu đang chứng minh hiệu quả tốt (điểm hiệu quả cao,
  // do weekly-report tính từ số liệu Facebook thật) được "trừ bớt" số lần đã dùng một cách tương đối
  // — để nó được xoay vòng sớm/nhiều hơn so với chất liệu cùng mức độ dùng nhưng chưa chứng minh được
  // hiệu quả. Chất liệu chưa có dữ liệu (diemHieuQua = 0, ví dụ vừa thêm) không bị thiệt, vẫn xếp
  // theo đúng số lần đã dùng như bình thường.
  const REWEIGHT_FACTOR = 3; // chất liệu hiệu quả nhất trong nhóm được coi như "trẻ" hơn tối đa ~3 lần dùng
  for (const key of Object.keys(byCategory)) {
    const pool = byCategory[key];
    const maxDiemHieuQua = Math.max(0, ...pool.map((f) => f.diemHieuQua || 0));
    for (const f of pool) {
      const relativeScore = maxDiemHieuQua > 0 ? (f.diemHieuQua || 0) / maxDiemHieuQua : 0;
      f._sortKey = f.soLanDaDung - relativeScore * REWEIGHT_FACTOR;
    }
    pool.sort((a, b) => a._sortKey - b._sortKey);
  }

  return {
    thucTrang: byCategory["Thực trạng xã hội"],
    trietLy: byCategory["Triết lý/Tư duy"],
    quanDiem: byCategory["Quan điểm thật"],
    caNhan: byCategory["Cá nhân (dẫn chứng phụ)"],
    allByPageId,
  };
}

// Round-robin đơn giản: mỗi pool có 1 con trỏ riêng gắn trên chính mảng (thuộc tính _cursor).
function pickFromPool(pool, usedFactPageIds) {
  if (!pool._cursor) pool._cursor = 0;
  const fact = pool[pool._cursor % pool.length];
  pool._cursor++;
  usedFactPageIds.set(fact.pageId, (usedFactPageIds.get(fact.pageId) || 0) + 1);
  return fact;
}

// Map giá trị visualStyle (tiếng Anh, do Gemini trả về trong JSON) sang đúng tên option đã tạo
// trong cột "Kiểu ảnh" trên Notion. Trả về "" (rỗng) cho slot Clip — cột này chỉ áp dụng cho
// Bài viết + ảnh, không áp dụng cho video.
function visualStyleLabel(visualStyle) {
  const map = { checklist: "Checklist card", grid: "Lưới tham khảo", poster: "Poster hero" };
  return map[visualStyle] || "";
}

function performanceNote(fact) {
  if (!fact || !fact.diemHieuQua || fact.diemHieuQua <= 0) return "";
  return `Ghi chú hiệu quả: chất liệu này đã ghi nhận trung bình ${fact.diemHieuQua.toFixed(1)} lượt click vào link/bài trong các bài trước — cân nhắc khai thác tiếp góc độ đã chứng minh hiệu quả này, có thể xoay sang 1 khía cạnh/ví dụ khác để không lặp lại y nguyên bài cũ.`;
}

// Thêm 15/8 — theo yêu cầu Âu Dương: với chất liệu có số liệu, nguồn là bằng chứng quan trọng, phải
// trích rõ ràng chứ không nói chung chung. Trước đây prompt không hề đưa URL nguồn (dù Notion có sẵn)
// vào phần chất liệu, nên Gemini không có gì để trích dẫn cụ thể. Dòng này đưa URL vào (nếu có) kèm
// hướng dẫn ngắn để model tự suy ra tên đơn vị/nguồn phát hành từ URL mà trích dẫn tự nhiên trong bài.
function sourceLine(fact) {
  if (!fact) return "";
  if (fact.sourceUrl) {
    return `Nguồn tham khảo: ${fact.sourceUrl} (BẮT BUỘC nêu rõ tên đơn vị/nguồn phát hành số liệu này trong bài bằng lời văn tự nhiên, ví dụ "theo báo Tuổi Trẻ", "theo số liệu Bộ GD&ĐT", "theo khảo sát của [tên tổ chức]" — tự suy ra tên nguồn phù hợp từ URL/ngữ cảnh; KHÔNG dán nguyên URL vào bài, KHÔNG nói chung chung kiểu "theo khảo sát" hay "theo thống kê" mà không nêu rõ ai khảo sát/thống kê.)`;
  }
  return `Nguồn tham khảo: (không có URL cụ thể cho chất liệu này) — nếu phần "Sự thật/số liệu" ở trên đã tự nêu tên nguồn (ví dụ đã ghi sẵn "theo khảo sát Soha Insight"), vẫn PHẢI giữ nguyên tên nguồn đó khi viết. Nếu thực sự không có tên nguồn nào để trích, KHÔNG được tự bịa ra 1 nguồn không có thật — có thể diễn đạt số liệu ở mức khái quát hơn thay vì gắn cho 1 đơn vị cụ thể không có căn cứ.`;
}

// Thêm 15/8 (chỉnh lại theo yêu cầu Âu Dương: ngưỡng 80%, TỰ code quyết định chứ không để Gemini tự ý
// quyết định có viết lại hay không — Gemini chỉ có nhiệm vụ CHẤM ĐIỂM + LUÔN kèm 1 bản viết lại dự
// phòng, code so điểm với ngưỡng rồi mới quyết định dùng bản nào). Rút gọn từ 1 bộ câu lệnh "phân tích
// bài viral" (8 bước phân tích đầy đủ) xuống còn đúng phần hữu ích cho pipeline tự động: chấm nhanh 3
// tiêu chí rồi có sẵn bản viết lại mạnh hơn để dùng khi cần. Đây là bước TÙY CHỌN (best-effort): nếu
// lỗi bất kỳ đâu ở đây, giữ nguyên caption gốc đã qua looksCompleteCaption() và log cảnh báo, KHÔNG làm
// hỏng cả slot vì bước này.
const SELF_CHECK_THRESHOLD_PERCENT = 80; // điểm trung bình (quy đổi %) >= mức này thì giữ nguyên bản gốc, dưới mức này thì dùng bản viết lại.

async function selfCheckAndImproveCaption(caption, styleGuide, { isClip, dateStr, time } = {}) {
  const prompt = `Bạn là chuyên gia biên tập content Facebook, đang chấm và tinh chỉnh lại 1 bài đăng ĐÃ VIẾT XONG cho trang Tiara Edu — không viết bài mới, chỉ đánh giá và viết lại mạnh hơn.

=== VĂN PHONG BẮT BUỘC (bài dưới đây phải tuân theo đúng các quy tắc này) ===
${styleGuide}

=== BÀI CẦN CHẤM ===
${caption}

Nhiệm vụ:
1. Chấm điểm 1-10 cho 3 tiêu chí: hook mở đầu (có đủ mạnh, đúng thực trạng thật không, VÀ nếu có dùng số liệu thì có nêu rõ nguồn cụ thể hay chỉ nói chung chung "theo khảo sát"/"theo thống kê" không nêu rõ ai — nói chung chung thì phải trừ điểm), cấu trúc/giữ chân người đọc (mạch lạc, đúng 1 trong 3 hướng thân bài không), CTA kết bài (có rõ ràng, đúng nhóm CTA cho phép không, có hashtag chưa).
2. LUÔN viết 1 bản MẠNH HƠN (dù điểm cao hay thấp, không được để trống) — sửa đúng chỗ còn yếu, nhưng TUYỆT ĐỐI giữ nguyên chất liệu/sự thật/số liệu, chiều hướng nội dung (đặc biệt cột sĩ diện gia đình nếu bài có dùng), và mọi tên riêng đã được ẩn danh hoá — CHỈ được chỉnh câu chữ/cấu trúc để mạnh hơn, không đổi ý, không thêm bớt chất liệu ngoài bài gốc, không đổi độ dài quá 20% so với bản gốc. Việc có DÙNG bản này hay không do hệ thống tự quyết định dựa trên điểm số bạn chấm ở bước 1, không phải việc của bạn.

Trả về ĐÚNG một object JSON (không giải thích gì thêm, không dùng markdown code fence):
{
  "diemHook": số 1-10,
  "diemCauTruc": số 1-10,
  "diemCTA": số 1-10,
  "banVietLai": "bản viết lại mạnh hơn, đầy đủ (kể cả CTA + hashtag) — LUÔN phải có nội dung, không để trống"
}`;

  const { text } = await geminiGenerateText(prompt, { maxOutputTokens: 4096 });
  const parsed = extractJson(text);
  const avgScore10 = (Number(parsed.diemHook) + Number(parsed.diemCauTruc) + Number(parsed.diemCTA)) / 3;
  const avgPercent = avgScore10 * 10; // quy đổi thang 1-10 sang % để so với SELF_CHECK_THRESHOLD_PERCENT
  const scoreLog = `${avgPercent.toFixed(0)}% (hook ${parsed.diemHook}, cấu trúc ${parsed.diemCauTruc}, CTA ${parsed.diemCTA})`;

  if (avgPercent >= SELF_CHECK_THRESHOLD_PERCENT) {
    console.log(`   -> Slot ${dateStr} ${time}: tự chấm điểm ${scoreLog} — đạt ngưỡng ${SELF_CHECK_THRESHOLD_PERCENT}%, giữ nguyên bản gốc.`);
    return caption;
  }

  const revised = String(parsed.banVietLai || "").trim();
  if (revised && looksCompleteCaption(revised)) {
    console.log(`   -> Slot ${dateStr} ${time}: tự chấm điểm ${scoreLog} — dưới ngưỡng ${SELF_CHECK_THRESHOLD_PERCENT}%, dùng bản viết lại mạnh hơn.`);
    return revised;
  }
  // Điểm dưới ngưỡng nhưng bản viết lại trống/không hợp lệ (cụt ngang) — thà giữ bản gốc (đã chắc chắn
  // hợp lệ qua looksCompleteCaption trước đó) còn hơn dùng 1 bản hỏng.
  console.warn(
    `   -> Slot ${dateStr} ${time}: tự chấm điểm ${scoreLog} — dưới ngưỡng nhưng bản viết lại trống/không hợp lệ, giữ nguyên bản gốc.`
  );
  return caption;
}

async function draftSlotContent(slot, styleGuide, imageStyleGuide, weeklyConfig) {
  const isClip = slot.loai === "Clip";
  const captionLengthInstruction = (weeklyConfig && weeklyConfig.doDaiCaption) || "300-500 chữ";
  const prompt = `Bạn đang viết 1 bài đăng Facebook cho trang công ty Tiara Edu. Bắt buộc viết đúng văn phong dưới đây, đúng cấu trúc, không viết theo giọng "AI/copywriter" thông thường.

=== VĂN PHONG & CẤU TRÚC BẮT BUỘC ===
${styleGuide}
${
  weeklyConfig && weeklyConfig.mucTieu
    ? `
=== ĐỊNH HƯỚNG RIÊNG CHO TUẦN NÀY (do Âu Dương đặt ra, ƯU TIÊN bám sát định hướng này khi phù hợp với chất liệu bên dưới — nhưng vẫn phải dùng đúng chất liệu đã chọn, không tự bịa nội dung ngoài chất liệu) ===
${weeklyConfig.mucTieu}
`
    : ""
}${
  weeklyConfig && weeklyConfig.tongGiong
    ? `
=== NHẤN MẠNH THÊM VỀ TÔNG GIỌNG CHO TUẦN NÀY (bổ sung thêm cho văn phong gốc ở trên, KHÔNG thay thế các quy tắc bắt buộc như ẩn danh hoá chất liệu cá nhân) ===
${weeklyConfig.tongGiong}
`
    : ""
}
=== PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH (bắt buộc tuân theo khi viết ${isClip ? "imagePrompt (ảnh nền clip)" : "mediaPrompt"} bên dưới, để giữ đúng 1 bộ nhận diện thương hiệu xuyên suốt cả ảnh Bài viết lẫn ảnh nền Clip) ===
${imageStyleGuide}
${
  isClip
    ? `
LƯU Ý RIÊNG CHO ẢNH NỀN CLIP (imagePrompt): đây là ảnh NỀN phía sau thẻ chữ, sẽ bị làm mờ/tối bớt và
bị thẻ chữ phủ gần hết khung hình — nên CHỈ áp dụng đúng tông màu (nhóm nền tối jewel-tone hoặc sáng
marble/cream, tuỳ mood bài) và ánh sáng/chiều sâu 3D nêu ở trên để nhất quán với ảnh Bài viết + ảnh.
KHÔNG áp dụng 3 kiểu bố cục checklist/grid/poster (ảnh nền clip không có bố cục kiểu đó), và tuyệt đối
KHÔNG render bất kỳ chữ nào trong ảnh nền này (chữ do hệ thống tự vẽ đè lên sau bằng ffmpeg).`
    : ""
}

=== CHẤT LIỆU CHO BÀI NÀY ===
Định dạng bài: ${isClip ? "Clip ngắn dạng THẺ CHỮ (checklist card chạy trên màn hình, kiểu Reels đang hot: tiêu đề bắt mắt + vài ý gạch đầu dòng có dấu ✓, xem chi tiết bên dưới) — caption Facebook đi kèm ngắn gọn, súc tích, vì nội dung chính nằm trên thẻ chữ" : `Bài viết + ảnh minh hoạ (caption đầy đủ ${captionLengthInstruction})`}

1) Thực trạng xã hội (BẮT BUỘC mở đầu):
Chủ đề: ${slot.thucTrangFact.title}
Sự thật/số liệu: ${slot.thucTrangFact.suThat}
Góc nhìn mới: ${slot.thucTrangFact.gocNhinMoi}
${sourceLine(slot.thucTrangFact)}
${performanceNote(slot.thucTrangFact)}

2) Nhánh thân bài (${slot.branchLabel}):
${
  slot.branchFact
    ? `Chủ đề: ${slot.branchFact.title}\nNgộ nhận: ${slot.branchFact.ngoNhan}\nSự thật/quan điểm: ${slot.branchFact.suThat}\nGóc nhìn mới: ${slot.branchFact.gocNhinMoi}\n${sourceLine(slot.branchFact)}\n${performanceNote(slot.branchFact)}`
    : "(không có chất liệu nhánh cụ thể — tự phát triển thêm từ chất liệu thực trạng ở trên theo đúng hướng " + slot.branchLabel + ")"
}

${
  slot.personalFact
    ? `3) Dẫn chứng phụ cá nhân (dùng NGẮN GỌN, tối đa 20% bài):\nChủ đề: ${slot.personalFact.title}\nChất liệu: ${slot.personalFact.chatLieuThat || slot.personalFact.suThat}\nLƯU Ý BẮT BUỘC: viết lại chất liệu này theo đúng quy tắc "Ẩn danh hoá chất liệu cá nhân liên quan chồng/con" đã nêu trong văn phong ở trên — KHÔNG dùng tên riêng của con dù chất liệu gốc phía trên có ghi tên thật, KHÔNG nói thẳng "chồng tôi"/"con tôi", chuyển thành 1 case/trường hợp khách quan Tiara Edu từng đồng hành (ví dụ: "một bạn học sinh", "một người cha mình từng nghe kể").`
    : "3) (Không bắt buộc dẫn chứng cá nhân cho bài này — có thể bỏ qua phần này.)"
}

${
  isClip
    ? `Vì đây là bài đăng kèm CLIP dạng thẻ chữ, hãy viết caption ĐẦY ĐỦ (${captionLengthInstruction}, giống độ dài caption của "Bài viết + ảnh" tuần này) — viết lại TRỌN VẸN toàn bộ nội dung mà thẻ chữ định truyền tải, không chỉ tóm tắt/bổ sung ngắn như trước nữa. Lý do: nếu bạn viết NHIỀU HƠN 3 cardItems (xem hướng dẫn "QUY CÁCH THẺ CHỮ" bên dưới), thẻ chữ trên clip CHỈ hiển thị được đúng 3 ý đầu tiên (thêm 1 slide ngắn cuối clip mời xem tiếp caption), các ý còn lại KHÔNG hiện trên clip — nên caption LUÔN phải là nơi người xem đọc được đầy đủ nội dung. Nếu rơi vào trường hợp này (viết hơn 3 cardItems), CÂU MỞ ĐẦU của caption BẮT BUỘC phải là 1 câu gợi tò mò nhắc tới ý CUỐI CÙNG (ý chắc chắn không hiện trên thẻ chữ), ví dụ dạng "Phần quan trọng nhất là ý cuối cùng: [gợi mở ngắn, đừng tiết lộ hết]..." — để kéo người xem clip bấm vào đọc hết caption tìm phần còn thiếu.

=== QUY CÁCH THẺ CHỮ (bắt buộc, tham khảo đúng dạng "checklist card" đang hot trên Reels giáo dục) ===
Thẻ gồm: 1 tiêu đề ngắn gọn, bắt mắt (dạng "X điều/mốc/dấu hiệu... cần biết") + 3-5 ý (tối đa 7 nếu chất liệu thực sự cần), mỗi ý có 1 dòng tiêu đề ngắn (kèm dấu ✓ ở đầu, dưới 8-10 chữ) và 1 dòng giải thích ngắn bên dưới (1 câu, dưới 20 chữ) — càng ngắn gọn, dễ đọc lướt càng tốt, KHÔNG viết đoạn văn dài trên thẻ (đoạn văn dài để dành cho caption). LƯU Ý QUAN TRỌNG: thẻ chữ trên clip CHỈ hiển thị được TỐI ĐA 3 mục — nếu viết hơn 3 cardItems, hệ thống tự giữ 3 mục ĐẦU và cắt các mục còn lại (chỉ còn trong caption), nên chỉ viết hơn 3 mục khi chất liệu thực sự cần, và BẮT BUỘC sắp xếp thứ tự các ý từ GỢI TÒ MÒ/hấp dẫn nhất lên trước, chi tiết/kết luận để cuối — vài ý đầu cần đủ hấp dẫn để giữ chân người xem dù không thấy hết trên thẻ. TUYỆT ĐỐI KHÔNG dùng emoji trong cardTitle/cardItems/cardNote (khác với caption thì dùng emoji thoải mái) — chữ trên thẻ do ffmpeg tự vẽ bằng font chữ thường, không hiển thị được emoji, sẽ ra ô vuông trống rất xấu. Có thể có thêm 1 dòng ghi chú/đúc kết ngắn ở cuối thẻ (không bắt buộc — LƯU Ý ghi chú này chỉ hiện khi thẻ có tối đa 3 mục và không bị cắt, nếu nội dung dài hơn 3 mục thì ghi chú sẽ không hiển thị, nhường chỗ cho slide mời đọc caption).${
        slot.hasVoiceover
          ? "\n\nSlot này thuộc nhóm CÓ GIỌNG ĐỌC THẬT — cần thêm 1 kịch bản lồng tiếng (voiceoverScript). QUAN TRỌNG: TOÀN BỘ clip (kể cả loại có giọng đọc) đều giới hạn tối đa 10 giây, nên voiceoverScript PHẢI RẤT NGẮN GỌN: khoảng 20-28 chữ (~7-9 giây khi đọc với tốc độ nói tự nhiên) — viết lại đúng phần cốt lõi nhất của nội dung thẻ chữ ở trên. VỀ GIỌNG ĐỌC (thêm 15/8): dù rất ngắn, vẫn viết như đang NGỒI NÓI CHUYỆN TRỰC TIẾP với phụ huynh đang nghe — mềm mại, có cảm xúc nhưng không bi luỵ, TUYỆT ĐỐI không giảng dạy/lên lớp đạo lý, không cố tạo động lực sáo rỗng kiểu hô khẩu hiệu — KHÔNG đọc máy móc từng gạch đầu dòng, không có hashtag. Nếu bạn viết NHIỀU HƠN 3 cardItems: giọng đọc CHỈ được kể đúng 3 ý ĐẦU TIÊN hiện trên thẻ (không nhắc tới ý thứ 4 trở đi, vì màn hình lúc đó đã chuyển sang slide mời đọc caption rồi, nhắc tới sẽ bị lệch hình-tiếng) — nếu còn đủ trong giới hạn 20-28 chữ thì kết bằng 1 câu mời cực ngắn kiểu \"còn nữa, xem caption nhé\", không bắt buộc nếu đã đủ chữ. Nếu chỉ viết tối đa 3 cardItems (không bị cắt) thì kể đúng nội dung 3 ý đó trong đúng giới hạn 20-28 chữ, không cần câu mời."
          : "\n\nSlot này KHÔNG có giọng đọc thật (chạy chữ + nhạc nền không lời) — vẫn viết trường voiceoverScript nhưng có thể để ngắn gọn, không dùng đến khi đăng."
      }`
    : ""
}

=== TÓM TẮT CẤU TRÚC BẮT BUỘC CHO "caption" (thêm 15/8, rút gọn từ 1 bộ câu lệnh viết content viral đã qua kiểm chứng — chỉ giữ phần khớp với văn phong Tiara Edu ở trên, KHÔNG được override bất kỳ quy tắc bắt buộc nào đã nêu, đặc biệt ẩn danh hoá và chiều hướng cột sĩ diện) ===
Viết caption theo đúng 4 khối sau, LIỀN MẠCH thành 1 bài (không cần ghi số thứ tự/tiêu đề khối ra ngoài bài thật):
1. Hook — ĐÚNG 1 câu duy nhất, mạnh, dựa trên thực trạng/số liệu thật ở mục (1) phía trên, đúng 1 trong các công thức hook đã nêu trong văn phong. QUAN TRỌNG (thêm 15/8, theo yêu cầu Âu Dương): số liệu là BẰNG CHỨNG quan trọng nhất của bài — khi hook (hoặc bất kỳ chỗ nào trong bài) dùng một con số/số liệu cụ thể, PHẢI nêu rõ nguồn của số liệu đó theo đúng hướng dẫn ở dòng "Nguồn tham khảo" trong mục (1)/(2) phía trên — không được nói lướt qua kiểu chung chung "theo khảo sát", "theo thống kê", "nhiều chuyên gia cho rằng" mà không gắn với 1 nguồn cụ thể nào. Có thể diễn đạt mềm mại, tự nhiên (không cần văn phong học thuật khô khan, không cần dán link) nhưng KHÔNG được lướt qua phần nguồn.
2. Nhận diện vấn đề — 1 đoạn ngắn (khoảng 40-80 chữ nếu là Bài viết, ngắn hơn nếu là Clip): gọi đúng nỗi lo/tình huống người mẹ đang gặp, để mẹ thấy "đúng là mình" trước khi vào phần chính.
3. Thân bài chính — viết theo 1 trong 2 loại chất liệu ở mục (2) phía trên (${slot.branchLabel}), TRÌNH BÀY theo 1 trong 3 hướng sau (tự chọn hướng phù hợp nhất với chất liệu này, không nhất thiết phải là hướng ứng với đúng tên loại chất liệu): Triết lý/Tư duy (lồng ghép nhân quả/Ho'oponopono/NLP như lăng kính diễn giải) / Quan điểm thật (phát biểu thẳng lập trường, dám nói ngược số đông) / Danh sách đánh số (5-7 ý, mỗi ý PHẢI đủ 3 phần đúng thứ tự: (a) tiêu đề dấu hiệu/sai lầm 1 dòng đậm, (b) 1 câu mô tả tình huống quen thuộc + hậu quả âm thầm, (c) 1 câu gợi ý điều chỉnh ngay, thực tế, không rao giảng — dùng hướng này khi chất liệu hợp dạng liệt kê, bất kể loại chất liệu là Triết lý/Tư duy hay Quan điểm thật). Nếu thân bài cũng dùng thêm số liệu/con số cụ thể (ngoài số liệu đã dùng ở Hook), áp dụng ĐÚNG quy tắc trích nguồn ở mục 1 phía trên cho số liệu đó luôn — không riêng gì Hook.
4. CTA — ĐÚNG 1 câu chốt cuối bài, theo đúng nhóm CTA cho phép trong văn phong (KHÔNG dùng nhóm "mua ngay/chốt đơn"), theo sau bởi 3-5 hashtag cụ thể.

Trả về ĐÚNG một object JSON (không giải thích gì thêm, không dùng markdown code fence):
{
  "caption": "toàn bộ nội dung bài đăng hoàn chỉnh theo đúng 4 khối ở trên, kể cả CTA và 3-5 hashtag cụ thể ở cuối",
  ${
    isClip
      ? `"cardTitle": "tiêu đề ngắn gọn bắt mắt cho thẻ chữ, tiếng Việt có dấu, có thể viết hoa toàn bộ",
  "cardItems": [
    { "heading": "ý 1, dưới 10 chữ, KHÔNG cần tự thêm dấu ✓ (hệ thống tự thêm)", "detail": "giải thích ngắn 1 câu, dưới 20 chữ" }
  ] (mảng 3-5 phần tử theo đúng mẫu trên),
  "cardNote": "1 câu đúc kết/ghi chú ngắn ở cuối thẻ, có thể để chuỗi rỗng nếu không cần",
  "importantAnnouncement": true hoặc false (true nếu nội dung mang tính thông báo/mốc thời gian quan trọng, nên dùng nền đỏ burgundy nhấn mạnh thay vì pastel mặc định),
  "voiceoverScript": "xem hướng dẫn ở trên",
  "imagePrompt": "một prompt tiếng Anh (3-5 câu) cho ẢNH NỀN minh hoạ phía sau thẻ chữ (thẻ chữ sẽ phủ gần hết khung hình và ảnh nền sẽ bị làm mờ/tối bớt tự động, nên ảnh nền chỉ cần đúng tông ấm áp sang trọng, không cần chi tiết phức tạp) — tuyệt đối KHÔNG có chữ trong ảnh, KHÔNG có khuôn mặt người thật cụ thể, KHÔNG vẽ logo/vương miện gì cả"`
      : `"visualStyle": "một trong 3 giá trị: checklist | grid | poster — chọn đúng theo hướng dẫn ở phần PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH phía trên, dựa vào chất liệu bài này",
  "importantAnnouncement": true hoặc false (true nếu nội dung mang tính thông báo/con số đặc biệt gây chú ý mạnh, nên dùng nền đậm/tương phản mạnh hơn để nhấn mạnh thay vì màu mặc định),
  "mediaPrompt": "một prompt HOÀN CHỈNH bằng tiếng Anh (6-10 câu) để tạo ảnh bằng AI, tự viết theo ĐÚNG visualStyle vừa chọn và ĐÚNG mọi quy tắc trong phần PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH ở trên (tỷ lệ khung hình, nền, ánh sáng 3D, bố cục, phông chữ). BẮT BUỘC câu đầu tiên của prompt phải chỉ định tỷ lệ khung hình: 'Vertical portrait image, aspect ratio 4:5 (1080x1350px)', và bố cục căn giữa nội dung quan trọng, tránh sát 2 mép trái/phải. PHẢI ghi rõ trong prompt: trích dẫn nguyên văn (trong dấu ngoặc kép) từng dòng chữ tiếng Việt cần render trên ảnh (tiêu đề, các mục, chú thích), viết đúng chính tả và ĐẦY ĐỦ dấu tiếng Việt, không rút gọn hay bỏ dấu. BẮT BUỘC ghi rõ trong prompt: chừa trống 1 khoảng nhỏ sạch sẽ ở góc dưới bên trái ảnh (khoảng 18% chiều rộng, không đặt chữ hay chi tiết đồ hoạ nào đè lên đó) — TUYỆT ĐỐI KHÔNG tự vẽ logo, vương miện, hay chữ 'Tiara'/'Tiara Edu' dưới bất kỳ hình thức nào trong ảnh, vì hệ thống sẽ tự dán logo thật vào đúng vị trí đó sau khi tạo ảnh xong."`
  }
}`;

  // Thêm 15/8: thử lại tối đa MAX_CAPTION_ATTEMPTS lần thay vì chấp nhận ngay kết quả đầu tiên. Mỗi
  // lần thử coi là lỗi (và thử lại) nếu: (a) geminiGenerateText tự ném lỗi vì bị cắt ngang giữa chừng
  // (finishReason != STOP — xem lib.mjs), (b) không tách được JSON hợp lệ từ text trả về, hoặc (c) JSON
  // tách được nhưng field "caption" tự nó có vẻ cụt ngang (quá ngắn / không kết thúc bằng dấu câu hay
  // hashtag — xem looksCompleteCaption trong lib.mjs). Trước đây bất kỳ lỗi nào ở bước (a)/(b) đều rơi
  // thẳng xuống nhánh "lưu văn bản thô" — chính là nguyên nhân các bài đăng thật bị cụt, không có CTA.
  let lastErr;
  for (let attempt = 1; attempt <= MAX_CAPTION_ATTEMPTS; attempt++) {
    try {
      const { text } = await geminiGenerateText(prompt);
      const parsed = extractJson(text);
      let caption = parsed.caption || "";
      if (!looksCompleteCaption(caption)) {
        throw new Error(
          `Caption có vẻ bị cụt ngang (dài ${caption.length} ký tự, không kết thúc bằng dấu câu/hashtag hợp lệ) — 60 ký tự cuối: "...${caption.slice(-60)}"`
        );
      }
      // Thêm 15/8: bước tự chấm điểm/viết lại (xem selfCheckAndImproveCaption ở trên) — best-effort,
      // KHÔNG làm hỏng cả lần thử nếu bước này lỗi (ví dụ Gemini lại bị cắt ngang ở chính bước chấm
      // điểm) — trong trường hợp đó chỉ log cảnh báo và giữ nguyên caption gốc đã qua kiểm tra ở trên.
      try {
        caption = await selfCheckAndImproveCaption(caption, styleGuide, {
          isClip,
          dateStr: slot.dateStr,
          time: slot.time,
        });
      } catch (selfCheckErr) {
        console.warn(
          `   (Slot ${slot.dateStr} ${slot.time} — bước tự chấm điểm lỗi, giữ nguyên caption gốc): ${selfCheckErr.message}`
        );
      }
      if (isClip) {
        const mediaPrompt = buildClipSpecText({
          cardTitle: parsed.cardTitle || "",
          cardItems: Array.isArray(parsed.cardItems) ? parsed.cardItems : [],
          cardNote: parsed.cardNote || "",
          importantAnnouncement: !!parsed.importantAnnouncement,
          hasVoiceover: !!slot.hasVoiceover,
          voiceoverScript: parsed.voiceoverScript || "",
          imagePrompt: parsed.imagePrompt || "",
        });
        return { caption, mediaPrompt, visualStyle: "", needsManualReview: false };
      }
      return {
        caption,
        mediaPrompt: parsed.mediaPrompt || "",
        visualStyle: parsed.visualStyle || "checklist",
        needsManualReview: false,
      };
    } catch (err) {
      lastErr = err;
      console.warn(
        `   (Slot ${slot.dateStr} ${slot.time} — lần thử ${attempt}/${MAX_CAPTION_ATTEMPTS} lỗi): ${err.message}`
      );
    }
  }
  // Đã thử hết MAX_CAPTION_ATTEMPTS lần vẫn không ra được caption hoàn chỉnh — KHÔNG được âm thầm lưu
  // văn bản thô/dở dang nữa (đó chính là bug cũ gây ra các bài đăng cụt ngang không CTA trên Facebook
  // thật). Thay vào đó trả về 1 placeholder đánh dấu RẤT rõ để Âu Dương biết dòng này cần tự viết tay —
  // daily-publish.mjs cũng có kiểm tra riêng để từ chối đăng nếu caption còn dính marker này.
  console.error(
    `   -> Slot ${slot.dateStr} ${slot.time}: hết ${MAX_CAPTION_ATTEMPTS} lần thử vẫn lỗi, đánh dấu cần viết tay. Lỗi cuối: ${lastErr.message}`
  );
  return {
    caption: `${MANUAL_REVIEW_MARKER}\n\nGemini không viết được caption hoàn chỉnh sau ${MAX_CAPTION_ATTEMPTS} lần thử (lỗi cuối: ${lastErr.message}). Âu Dương cần tự viết lại caption cho bài này trước khi duyệt — KHÔNG duyệt dòng này khi còn dòng cảnh báo phía trên.`,
    mediaPrompt: "",
    visualStyle: "checklist",
    needsManualReview: true,
  };
}

async function writeSlotToNotion(slot) {
  const sourceFactTitles = [slot.thucTrangFact?.title, slot.branchFact?.title, slot.personalFact?.title]
    .filter(Boolean)
    .join(" | ");
  const sourceFactIds = [slot.thucTrangFact?.pageId, slot.branchFact?.pageId, slot.personalFact?.pageId]
    .filter(Boolean)
    .join(",");

  const titlePrefix = slot.needsManualReview ? `${MANUAL_REVIEW_MARKER} ` : "";
  await notionCreatePage({
    parentDataSourceId: NOTION_WEEKLY_DATA_SOURCE_ID,
    properties: {
      "Tiêu đề": notionTitleProp(`${titlePrefix}${slot.dateStr} ${slot.time} — ${slot.thucTrangFact.title}`),
      "Ngày đăng": notionDateProp(slot.dateStr),
      "Giờ đăng": notionSelectProp(slot.time),
      Loại: notionSelectProp(slot.loai),
      "Loại chất liệu chính": notionSelectProp(slot.branchLabel),
      "Chất liệu nguồn": notionRichTextProp(`${sourceFactTitles}\n[ids:${sourceFactIds}]`),
      "Caption nháp": notionRichTextProp(slot.caption),
      "Prompt ảnh/clip": notionRichTextProp(slot.mediaPrompt),
      "Kiểu ảnh": notionSelectProp(visualStyleLabel(slot.visualStyle)),
      "Trạng thái": notionSelectProp("Chờ duyệt"),
    },
  });
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
