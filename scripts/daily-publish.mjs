// Agent 3/3: DAILY-PUBLISH (chạy 5 lần/ngày, đúng 5 khung giờ đã lên kế hoạch)
//
// Việc này làm, cho ĐÚNG 1 khung giờ hiện tại:
// 1. Tìm trong database "Kế hoạch tuần" dòng có Ngày đăng = hôm nay, Giờ đăng = khung giờ hiện tại.
// 2. Nếu dòng đó KHÔNG ở trạng thái "Đã duyệt" -> bỏ qua, không đăng gì cả (mặc định an toàn).
// 3. Nếu "Đã duyệt": tuỳ cột "Loại" —
//    - "Bài viết + ảnh": tạo ảnh nền bằng Gemini, dán đè logo THẬT cố định (assets/logo/tiara-logo.png,
//      xem overlayLogo trong lib.mjs — không nhờ Gemini vẽ lại logo nữa), rồi đăng lên Facebook Page.
//    - "Clip": dựng video "thẻ chữ chạy trên màn hình" (ảnh nền AI + thẻ checklist đúng màu thương
//      hiệu + nhạc nền không lời, thỉnh thoảng có thêm giọng đọc tiếng Việt thật — xem parseClipSpec/
//      composeClipVideo trong lib.mjs), rồi đăng video đó lên Facebook Page.
//    Cả 2 trường hợp đều đăng bằng đúng "Caption nháp" (đã được Âu Dương duyệt/sửa), rồi cập nhật lại
//    Trạng thái = "Đã đăng" kèm link bài đăng thật.
//
// Vì đây là hành động ĐĂNG BÀI THẬT nên script cố tình bảo thủ: bất cứ điều gì không chắc chắn
// (không tìm thấy dòng, trạng thái chưa duyệt, thiếu caption...) đều dừng lại và log rõ lý do,
// KHÔNG bao giờ tự đoán hay tự đăng bừa.

import {
  optionalEnv,
  geminiGenerateImage,
  geminiGenerateSpeechWav,
  fbPostPhoto,
  fbPostVideo,
  notionQueryDataSource,
  notionUpdatePage,
  notionSelectProp,
  notionUrlProp,
  notionRichTextProp,
  getTitleText,
  getRichText,
  getSelectName,
  getDateStart,
  nowVietnam,
  isoDateVietnam,
  parseClipSpec,
  composeClipVideo,
  estimateCardReadingSeconds,
  getMediaDurationSeconds,
  overlayLogo,
} from "./lib.mjs";

const NOTION_WEEKLY_DATA_SOURCE_ID = optionalEnv(
  "NOTION_WEEKLY_DATA_SOURCE_ID",
  "da99a41a-e869-4bdd-b53a-d486bf70c76f"
);

// Cho phép truyền tay khung giờ qua biến môi trường SLOT_TIME khi chạy thử thủ công
// (workflow_dispatch); nếu không truyền, script tự suy ra khung giờ gần nhất với giờ chạy thật.
const KNOWN_SLOTS = ["07:00", "11:30", "17:00", "20:00", "21:30"];

async function main() {
  const now = nowVietnam();
  const todayStr = isoDateVietnam(now);
  const slotTime = optionalEnv("SLOT_TIME", null) || closestSlot(now);

  console.log(`1. Tìm bài đã lên kế hoạch cho ${todayStr} lúc ${slotTime}...`);
  const row = await findRow(todayStr, slotTime);

  if (!row) {
    console.log("Không tìm thấy dòng nào khớp ngày + giờ này trong Kế hoạch tuần. Dừng lại — không đăng gì cả.");
    return;
  }

  console.log(`   -> Tìm thấy: "${row.title}" (Trạng thái hiện tại: ${row.trangThai})`);

  if (row.trangThai !== "Đã duyệt") {
    console.log(`Dòng này chưa được duyệt (Trạng thái = "${row.trangThai}"). Bỏ qua, không đăng.`);
    return;
  }
  if (!row.caption) {
    console.log('Dòng đã "Đã duyệt" nhưng cột Caption nháp đang trống. Dừng lại để tránh đăng bài rỗng — vào Notion bổ sung caption rồi chạy lại thủ công.');
    return;
  }

  console.log(`2. Tạo media (${row.loai}) bằng Gemini...`);
  let post;
  if (row.loai === "Clip") {
    const spec = parseClipSpec(row.mediaPrompt);
    if (!spec.cardTitle && spec.cardItems.length === 0) {
      console.log('Cột "Prompt ảnh/clip" của dòng Clip này không đọc được đúng định dạng thẻ chữ (có thể do tạo từ bản cũ trước khi có tính năng clip chạy chữ). Dừng lại — vào Notion kiểm tra lại dòng này, hoặc chạy lại weekly-plan cho tuần này.');
      return;
    }
    console.log(`   -> Thẻ chữ "${spec.cardTitle}", ${spec.cardItems.length} ý${spec.hasVoiceover ? ", có giọng đọc" : ", chạy chữ (không giọng đọc)"}.`);

    console.log("2a. Tạo ảnh nền (Gemini)...");
    const imageBuffer = await geminiGenerateImage(spec.imagePrompt || row.caption);

    let voiceoverWavBuffer = null;
    let durationSec;
    if (spec.hasVoiceover && spec.voiceoverScript) {
      console.log("2b. Tạo giọng đọc tiếng Việt (Gemini TTS)...");
      voiceoverWavBuffer = await geminiGenerateSpeechWav(spec.voiceoverScript);
      const tmpPath = "/tmp/_voice_duration_check.wav";
      const { writeFile } = await import("node:fs/promises");
      await writeFile(tmpPath, voiceoverWavBuffer);
      durationSec = Math.max(12, Math.round(await getMediaDurationSeconds(tmpPath)) + 2);
    } else {
      durationSec = estimateCardReadingSeconds(spec);
    }
    console.log(`   -> Thời lượng clip: ${durationSec}s.`);

    console.log("2c. Dựng video (ảnh nền + thẻ chữ + nhạc nền, bằng ffmpeg)...");
    const videoBuffer = await composeClipVideo({
      imageBuffer,
      cardTitle: spec.cardTitle,
      cardItems: spec.cardItems,
      cardNote: spec.cardNote,
      importantAnnouncement: spec.importantAnnouncement,
      voiceoverWavBuffer,
      durationSec,
      outputPath: "/tmp/_clip_output.mp4",
    });

    console.log("3. Đăng video lên Facebook Page...");
    post = await fbPostVideo(row.caption, videoBuffer);
  } else {
    const imageBuffer = await geminiGenerateImage(row.mediaPrompt || row.caption);
    console.log("2a. Dán logo thật (assets/logo/tiara-logo.png) lên ảnh...");
    const finalImageBuffer = await overlayLogo(imageBuffer);
    console.log("3. Đăng ảnh lên Facebook Page...");
    post = await fbPostPhoto(row.caption, finalImageBuffer);
  }
  console.log(`   -> Đăng thành công: ${post.permalink}`);

  console.log("4. Cập nhật lại trạng thái trong Notion...");
  await notionUpdatePage(row.pageId, {
    "Trạng thái": notionSelectProp("Đã đăng"),
    "Link bài đăng": notionUrlProp(post.permalink),
    "FB Post ID": notionRichTextProp(post.id),
  });

  console.log("Hoàn tất.");
}

function closestSlot(now) {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let best = KNOWN_SLOTS[0];
  let bestDiff = Infinity;
  for (const slot of KNOWN_SLOTS) {
    const [h, m] = slot.split(":").map(Number);
    const diff = Math.abs(h * 60 + m - nowMinutes);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = slot;
    }
  }
  return best;
}

async function findRow(dateStr, slotTime) {
  const data = await notionQueryDataSource(NOTION_WEEKLY_DATA_SOURCE_ID, {
    filter: {
      and: [
        { property: "Ngày đăng", date: { equals: dateStr } },
        { property: "Giờ đăng", select: { equals: slotTime } },
      ],
    },
    page_size: 1,
  });
  const page = (data.results || [])[0];
  if (!page) return null;
  const props = page.properties;
  return {
    pageId: page.id,
    title: getTitleText(props["Tiêu đề"]),
    ngayDang: getDateStart(props["Ngày đăng"]),
    loai: getSelectName(props["Loại"]),
    trangThai: getSelectName(props["Trạng thái"]),
    caption: getRichText(props["Caption nháp"]),
    mediaPrompt: getRichText(props["Prompt ảnh/clip"]),
  };
}

main().catch((err) => {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
