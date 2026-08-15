// Agent 2/3: WEEKLY-PLAN (chạy 1 lần/tuần, khuyên nên đặt tối Chủ nhật hoặc sáng sớm Thứ 2)
//
// Việc này làm:
// 1. Lấy chất liệu từ ngân hàng sự thật trong Notion, ưu tiên chất liệu ít dùng nhất.
// 2. Ghép thành 35 slot cho cả tuần (5 bài/ngày x 7 ngày = 3 bài viết + 2 clip/ngày) — mặc định
//    luôn tính từ thứ Hai kế tiếp. Có thể ghi đè bằng biến môi trường/secret PLAN_START_DATE
//    (dạng YYYY-MM-DD) và PLAN_NUM_DAYS (số ngày, mặc định 7) khi cần chạy tay 1 đợt bổ sung
//    ngoài lịch bình thường (ví dụ lấp khoảng trống vài ngày còn lại của tuần hiện tại).
//    mỗi bài LUÔN mở đầu bằng 1 chất liệu "Thực trạng xã hội", rồi rẽ nhánh luân phiên
//    "Triết lý/Tư duy" hoặc "Quan điểm thật", thỉnh thoảng chèn thêm 1 chất liệu "Cá nhân"
//    làm dẫn chứng phụ (khoảng 1/5 số bài, đúng tinh thần "không quá 20%").
// 3. Dùng Gemini viết caption nháp + prompt ảnh/clip cho từng slot, đúng văn phong Tiara Edu.
// 4. Ghi toàn bộ 35 dòng vào database "Kế hoạch tuần" trên Notion, trạng thái "Chờ duyệt".
// 5. Tăng "Số lần đã dùng" của các chất liệu đã dùng trong tuần này.
//
// QUAN TRỌNG: Script này KHÔNG tạo ảnh/video thật và KHÔNG đăng bài — chỉ ra bản nháp để
// Âu Dương duyệt trên Notion. Việc tạo media + đăng bài thật sự nằm ở daily-publish.mjs,
// và chỉ chạy cho dòng nào đã được đổi Trạng thái thành "Đã duyệt".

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
  getTitleText,
  getRichText,
  getSelectName,
  getNumber,
  nowVietnam,
  isoDateVietnam,
  buildClipSpecText,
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

// Lịch mỗi ngày: giờ đăng + loại bài (3 bài viết + 2 clip/ngày như đã chốt).
const DAILY_SLOTS = [
  { time: "07:00", loai: "Bài viết + ảnh" },
  { time: "11:30", loai: "Bài viết + ảnh" },
  { time: "17:00", loai: "Clip" },
  { time: "20:00", loai: "Bài viết + ảnh" },
  { time: "21:30", loai: "Clip" },
];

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

    for (const slotDef of DAILY_SLOTS) {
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
    const draft = await draftSlotContent(slot, styleGuide, imageStyleGuide);
    slot.caption = draft.caption;
    slot.mediaPrompt = draft.mediaPrompt;
    slot.visualStyle = draft.visualStyle;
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

  console.log(
    `Hoàn tất. Đã tạo ${slots.length} dòng "Chờ duyệt" trong database Kế hoạch tuần — vào Notion để đọc, sửa, và đổi Trạng thái thành "Đã duyệt" cho từng dòng muốn cho đăng.`
  );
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

async function draftSlotContent(slot, styleGuide, imageStyleGuide) {
  const isClip = slot.loai === "Clip";
  const prompt = `Bạn đang viết 1 bài đăng Facebook cho trang công ty Tiara Edu. Bắt buộc viết đúng văn phong dưới đây, đúng cấu trúc, không viết theo giọng "AI/copywriter" thông thường.

=== VĂN PHONG & CẤU TRÚC BẮT BUỘC ===
${styleGuide}

${
  isClip
    ? ""
    : `=== PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH (bắt buộc tuân theo khi viết mediaPrompt bên dưới) ===
${imageStyleGuide}
`
}

=== CHẤT LIỆU CHO BÀI NÀY ===
Định dạng bài: ${isClip ? "Clip ngắn dạng THẺ CHỮ (checklist card chạy trên màn hình, kiểu Reels đang hot: tiêu đề bắt mắt + vài ý gạch đầu dòng có dấu ✓, xem chi tiết bên dưới) — caption Facebook đi kèm ngắn gọn, súc tích, vì nội dung chính nằm trên thẻ chữ" : "Bài viết + ảnh minh hoạ (caption đầy đủ 300-500 chữ)"}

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
    ? `Vì đây là bài đăng kèm CLIP dạng thẻ chữ, hãy viết caption ngắn hơn (80-150 chữ) nhưng vẫn giữ đúng cấu trúc và nhịp câu, coi như caption bổ sung cho nội dung đã có sẵn trên thẻ chữ (không lặp lại y nguyên).

=== QUY CÁCH THẺ CHỮ (bắt buộc, tham khảo đúng dạng "checklist card" đang hot trên Reels giáo dục) ===
Thẻ gồm: 1 tiêu đề ngắn gọn, bắt mắt (dạng "X điều/mốc/dấu hiệu... cần biết") + 3-5 ý, mỗi ý có 1 dòng tiêu đề ngắn (kèm dấu ✓ ở đầu, dưới 8-10 chữ) và 1 dòng giải thích ngắn bên dưới (1 câu, dưới 20 chữ) — càng ngắn gọn, dễ đọc lướt càng tốt, KHÔNG viết đoạn văn dài trên thẻ (đoạn văn dài để dành cho caption). Có thể có thêm 1 dòng ghi chú/đúc kết ngắn ở cuối thẻ (không bắt buộc).${
        slot.hasVoiceover
          ? "\n\nSlot này thuộc nhóm CÓ GIỌNG ĐỌC THẬT — cần thêm 1 kịch bản lồng tiếng (voiceoverScript): viết lại đúng nội dung thẻ chữ ở trên thành 1 đoạn văn nói tự nhiên (khoảng 60-110 chữ, ~20-35 giây khi đọc), giọng gần gũi như đang giải thích trực tiếp cho phụ huynh nghe, KHÔNG đọc máy móc từng gạch đầu dòng, không có hashtag."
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
  "mediaPrompt": "một prompt HOÀN CHỈNH bằng tiếng Anh (5-9 câu) để tạo ảnh bằng AI, tự viết theo ĐÚNG visualStyle vừa chọn và ĐÚNG mọi quy tắc trong phần PHONG CÁCH HÌNH ẢNH CỐ ĐỊNH ở trên (nền, ánh sáng 3D, bố cục, phông chữ). PHẢI ghi rõ trong prompt: nguyên văn mọi dòng chữ tiếng Việt cần render trên ảnh (tiêu đề, các mục, chú thích — đúng dấu). BẮT BUỘC ghi rõ trong prompt: chừa trống 1 khoảng nhỏ sạch sẽ ở góc dưới bên trái ảnh (khoảng 18% chiều rộng, không đặt chữ hay chi tiết đồ hoạ nào đè lên đó) — TUYỆT ĐỐI KHÔNG tự vẽ logo, vương miện, hay chữ 'Tiara'/'Tiara Edu' dưới bất kỳ hình thức nào trong ảnh, vì hệ thống sẽ tự dán logo thật vào đúng vị trí đó sau khi tạo ảnh xong."`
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
    },
  });
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
