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
// 4. Với mỗi slot "Bài viết + ảnh", cố gắng tìm 1 ẢNH THẬT từ nguồn chính thống (báo chí/cơ quan nhà
//    nước...) thay vì luôn để AI vẽ — ưu tiên dùng "Nguồn tham khảo" đã có sẵn trong Ngân hàng sự thật
//    (do research-listen.mjs tìm bằng Google Search grounding), nếu không có thì tự tìm mới. Thất bại
//    ở bất kỳ bước nào (không có nguồn, không lấy được ảnh đại diện...) đều tự fallback về ảnh AI như
//    cũ, không làm dừng cả kế hoạch tuần. Xem findRealIllustrationImage().
// 5. Dùng Gemini viết caption nháp + prompt ảnh/clip cho từng slot, đúng văn phong Tiara Edu (có
//    thêm định hướng/tông giọng riêng của tuần này nếu Âu Dương có điền ở bước 2, và câu trích dẫn
//    nguồn nếu bước 4 tìm được ảnh thật).
// 6. Ghi toàn bộ các dòng vào database "Kế hoạch tuần" trên Notion, trạng thái "Chờ duyệt".
// 7. Tăng "Số lần đã dùng" của các chất liệu đã dùng trong tuần này.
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
  notionQueryDataSource,
  notionCreatePage,
  notionUpdatePage,
  notionTitleProp,
  notionRichTextProp,
  notionSelectProp,
  notionNumberProp,
  notionDateProp,
  notionUrlProp,
  getTitleText,
  getRichText,
  getSelectName,
  getNumber,
  getUrl,
  nowVietnam,
  isoDateVietnam,
  buildClipSpecText,
  fetchOgImageUrl,
} from "./lib.mjs";

// Trong 14 slot Clip/tuần (2 slot/ngày x 7 ngày), chỉ đúng số lượng này có giọng đọc thật (Gemini
// TTS) — còn lại là "clip chạy chữ" thuần (thẻ chữ + nhạc nền không lời). Đổi số này nếu muốn tỉ lệ
// khác; xem README mục "Clip chạy chữ" để biết vì sao chỉ nên dùng giọng đọc cho một phần nhỏ.
const VOICEOVER_CLIPS_PER_WEEK = 2;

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

  console.log(`4. Tìm ảnh thật từ nguồn chính thống cho các bài "Bài viết + ảnh" (nếu có số liệu/thời sự phù hợp)...`);
  let realImageCount = 0;
  for (const slot of slots) {
    slot.realImage = await findRealIllustrationImage(slot);
    if (slot.realImage) realImageCount++;
  }
  console.log(
    `   -> Tìm được ảnh thật cho ${realImageCount} bài (còn lại tự vẽ ảnh AI như cũ).`
  );

  console.log(`5. Viết caption + nội dung ảnh/clip cho ${slots.length} bài bằng Gemini (có thể mất vài phút)...`);
  let done = 0;
  for (const slot of slots) {
    const draft = await draftSlotContent(slot, styleGuide, imageStyleGuide, weeklyConfig);
    slot.caption = draft.caption;
    slot.mediaPrompt = draft.mediaPrompt;
    slot.visualStyle = draft.visualStyle;
    done++;
    if (done % 5 === 0) console.log(`   -> Đã viết ${done}/${slots.length} bài...`);
  }

  console.log("6. Ghi kế hoạch tuần vào Notion...");
  for (const slot of slots) {
    await writeSlotToNotion(slot);
  }

  console.log("7. Cập nhật 'Số lần đã dùng' cho các chất liệu đã dùng trong tuần này...");
  for (const [pageId, extraUses] of usedFactPageIds.entries()) {
    const currentCount = pools.allByPageId.get(pageId)?.soLanDaDung ?? 0;
    await notionUpdatePage(pageId, { "Số lần đã dùng": notionNumberProp(currentCount + extraUses) });
  }

  console.log(
    `Hoàn tất. Đã tạo ${slots.length} dòng "Chờ duyệt" trong database Kế hoạch tuần — vào Notion để đọc, sửa, và đổi Trạng thái thành "Đã duyệt" cho từng dòng muốn cho đăng.`
  );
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
      loai: getSelectName(props["Loại chất liệu"]),
      soLanDaDung: getNumber(props["Số lần đã dùng"]),
      diemHieuQua: getNumber(props["Điểm hiệu quả (click TB)"]), // do weekly-report ghi ngược lại, 0 nếu chưa có dữ liệu
      // Do research-listen.mjs ghi khi tìm được nguồn thật qua Google Search grounding — dùng lại ở
      // đây làm ưu tiên 1 khi tìm ảnh minh hoạ thật (findRealIllustrationImage), rẻ hơn tìm mới.
      nguonThamKhao: getUrl(props["Nguồn tham khảo"]),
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

// Chỉ áp dụng cho slot "Bài viết + ảnh" (Clip vẫn luôn dùng ảnh nền do AI vẽ như cũ — theo đúng phạm
// vi đã chốt). Ưu tiên 1: dùng lại "Nguồn tham khảo" đã có sẵn của chính 2 chất liệu trong slot này
// (rẻ, không tốn thêm lượt gọi Gemini). Ưu tiên 2: nếu không có nguồn nào sẵn, gọi Gemini kèm Google
// Search grounding để tự tìm 1 nguồn thật liên quan tới đúng chủ đề. Cả 2 trường hợp đều thử lấy ảnh
// đại diện qua thẻ og:image/twitter:image của trang nguồn (fetchOgImageUrl). Thất bại ở BẤT KỲ bước
// nào đều trả về null — main() sẽ tự fallback dùng ảnh AI như cũ (mediaPrompt vẫn luôn được viết song
// song ở draftSlotContent để làm phương án dự phòng, xem daily-publish.mjs).
async function findRealIllustrationImage(slot) {
  if (slot.loai !== "Bài viết + ảnh") return null;

  const candidateSources = [];
  if (slot.thucTrangFact?.nguonThamKhao) candidateSources.push(slot.thucTrangFact.nguonThamKhao);
  if (slot.branchFact?.nguonThamKhao) candidateSources.push(slot.branchFact.nguonThamKhao);

  for (const sourceUrl of candidateSources) {
    const imageUrl = await fetchOgImageUrl(sourceUrl);
    if (imageUrl) {
      return { imageUrl, sourceUrl, sourceLabel: sourceLabelFromUrl(sourceUrl) };
    }
  }

  // Không có sẵn nguồn nào dùng được — thử tìm nguồn mới qua Gemini + Google Search grounding.
  try {
    const topic = slot.thucTrangFact?.suThat || slot.thucTrangFact?.title || "";
    if (!topic) return null;
    const prompt = `Tìm 1 bài báo/nguồn chính thống THẬT (báo chí uy tín, cơ quan nhà nước, tổ chức nghiên cứu), bằng tiếng Việt, có số liệu/thông tin liên quan trực tiếp tới chủ đề sau: "${topic}". Trả về ĐÚNG một object JSON (không giải thích gì thêm, không dùng markdown code fence): {"sourceUrl": "URL bài viết thật, đầy đủ https://...", "sourceName": "tên báo/nguồn, ví dụ Báo Tuổi Trẻ"}. Nếu không tìm được nguồn nào thật sự liên quan và đáng tin cậy, trả về {"sourceUrl": "", "sourceName": ""}.`;
    const { text } = await geminiGenerateText(prompt, { useSearchGrounding: true });
    const parsed = extractJson(text);
    if (!parsed?.sourceUrl) return null;
    const imageUrl = await fetchOgImageUrl(parsed.sourceUrl);
    if (!imageUrl) return null;
    return {
      imageUrl,
      sourceUrl: parsed.sourceUrl,
      sourceLabel: parsed.sourceName || sourceLabelFromUrl(parsed.sourceUrl),
    };
  } catch (err) {
    console.warn(`   (Không tìm được ảnh thật cho slot ${slot.dateStr} ${slot.time}, sẽ dùng ảnh AI: ${err.message})`);
    return null;
  }
}

function sourceLabelFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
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
${
  !isClip && slot.realImage
    ? `
=== ẢNH MINH HỌA THẬT ĐÃ TÌM ĐƯỢC (ưu tiên dùng thay ảnh AI) ===
Bài này sẽ dùng 1 ẢNH THẬT lấy từ nguồn "${slot.realImage.sourceLabel}" (${slot.realImage.sourceUrl}) làm ảnh minh hoạ chính — KHÔNG phải ảnh do AI vẽ. BẮT BUỘC: trong caption, thêm 1 câu trích dẫn nguồn thật tự nhiên (không cần format chú thích khô khan kiểu học thuật), ví dụ dạng "(Nguồn: ${slot.realImage.sourceLabel})" hoặc lồng ghép tự nhiên ngay trong câu văn có số liệu/thông tin liên quan — đặt ở đâu cũng được miễn có nhắc rõ tên nguồn, để đúng yêu cầu "bài có yếu tố thời sự/số liệu phải có dẫn chứng đúng nguồn".
`
    : ""
}
=== PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH (bắt buộc tuân theo khi viết ${isClip ? "imagePrompt (ảnh nền clip)" : "mediaPrompt"} bên dưới${!isClip && slot.realImage ? " — LƯU Ý: mediaPrompt ở đây chỉ để làm PHƯƠNG ÁN DỰ PHÒNG, phòng khi tải ảnh thật ở trên thất bại lúc đăng bài, nên vẫn viết đầy đủ như bình thường" : ""}, để giữ đúng 1 bộ nhận diện thương hiệu xuyên suốt cả ảnh Bài viết lẫn ảnh nền Clip) ===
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
${performanceNote(slot.thucTrangFact)}

2) Nhánh thân bài (${slot.branchLabel}):
${
  slot.branchFact
    ? `Chủ đề: ${slot.branchFact.title}\nNgộ nhận: ${slot.branchFact.ngoNhan}\nSự thật/quan điểm: ${slot.branchFact.suThat}\nGóc nhìn mới: ${slot.branchFact.gocNhinMoi}\n${performanceNote(slot.branchFact)}`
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
          ? "\n\nSlot này thuộc nhóm CÓ GIỌNG ĐỌC THẬT — cần thêm 1 kịch bản lồng tiếng (voiceoverScript). QUAN TRỌNG: TOÀN BỘ clip (kể cả loại có giọng đọc) đều giới hạn tối đa 10 giây, nên voiceoverScript PHẢI RẤT NGẮN GỌN: khoảng 20-28 chữ (~7-9 giây khi đọc với tốc độ nói tự nhiên) — viết lại đúng phần cốt lõi nhất của nội dung thẻ chữ ở trên, giọng gần gũi như đang giải thích trực tiếp cho phụ huynh nghe, KHÔNG đọc máy móc từng gạch đầu dòng, không có hashtag. Nếu bạn viết NHIỀU HƠN 3 cardItems: giọng đọc CHỈ được kể đúng 3 ý ĐẦU TIÊN hiện trên thẻ (không nhắc tới ý thứ 4 trở đi, vì màn hình lúc đó đã chuyển sang slide mời đọc caption rồi, nhắc tới sẽ bị lệch hình-tiếng) — nếu còn đủ trong giới hạn 20-28 chữ thì kết bằng 1 câu mời cực ngắn kiểu \"còn nữa, xem caption nhé\", không bắt buộc nếu đã đủ chữ. Nếu chỉ viết tối đa 3 cardItems (không bị cắt) thì kể đúng nội dung 3 ý đó trong đúng giới hạn 20-28 chữ, không cần câu mời."
          : "\n\nSlot này KHÔNG có giọng đọc thật (chạy chữ + nhạc nền không lời) — vẫn viết trường voiceoverScript nhưng có thể để ngắn gọn, không dùng đến khi đăng."
      }`
    : ""
}

Trả về ĐÚNG một object JSON (không giải thích gì thêm, không dùng markdown code fence):
{
  "caption": "toàn bộ nội dung bài đăng hoàn chỉnh, kể cả CTA và 3-5 hashtag cụ thể ở cuối",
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

  const { text } = await geminiGenerateText(prompt);
  try {
    const parsed = extractJson(text);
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
      return { caption: parsed.caption || "", mediaPrompt, visualStyle: "" };
    }
    return {
      caption: parsed.caption || "",
      mediaPrompt: parsed.mediaPrompt || "",
      visualStyle: parsed.visualStyle || "checklist",
    };
  } catch (err) {
    // Nếu Gemini không trả JSON hợp lệ, vẫn lưu caption thô để Âu Dương tự sửa thay vì làm hỏng cả tuần.
    console.warn(`   (Không parse được JSON cho slot ${slot.dateStr} ${slot.time}, lưu văn bản thô): ${err.message}`);
    return { caption: text, mediaPrompt: "", visualStyle: "" };
  }
}

async function writeSlotToNotion(slot) {
  const sourceFactTitles = [slot.thucTrangFact?.title, slot.branchFact?.title, slot.personalFact?.title]
    .filter(Boolean)
    .join(" | ");
  const sourceFactIds = [slot.thucTrangFact?.pageId, slot.branchFact?.pageId, slot.personalFact?.pageId]
    .filter(Boolean)
    .join(",");

  await notionCreatePage({
    parentDataSourceId: NOTION_WEEKLY_DATA_SOURCE_ID,
    properties: {
      "Tiêu đề": notionTitleProp(`${slot.dateStr} ${slot.time} — ${slot.thucTrangFact.title}`),
      "Ngày đăng": notionDateProp(slot.dateStr),
      "Giờ đăng": notionSelectProp(slot.time),
      Loại: notionSelectProp(slot.loai),
      "Loại chất liệu chính": notionSelectProp(slot.branchLabel),
      "Chất liệu nguồn": notionRichTextProp(`${sourceFactTitles}\n[ids:${sourceFactIds}]`),
      "Caption nháp": notionRichTextProp(slot.caption),
      "Prompt ảnh/clip": notionRichTextProp(slot.mediaPrompt),
      "Kiểu ảnh": notionSelectProp(visualStyleLabel(slot.visualStyle)),
      "Trạng thái": notionSelectProp("Chờ duyệt"),
      ...(slot.realImage
        ? {
            "Ảnh thật - URL ảnh": notionUrlProp(slot.realImage.imageUrl),
            "Ảnh thật - Nguồn (tên + link)": notionRichTextProp(
              `${slot.realImage.sourceLabel} — ${slot.realImage.sourceUrl}`
            ),
          }
        : {}),
    },
  });
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
