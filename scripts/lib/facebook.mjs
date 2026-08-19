// ============================================================================
// FACEBOOK GRAPH API
//
// LỖI A-10 ĐÃ SỬA: bản cũ đăng video xong trả về data.id — đó là VIDEO id, không
// phải POST id. Gọi insights bằng video id thì hỏng hoặc trả rỗng, nên MỌI Clip
// đều bị chấm 0 điểm. Vòng học vì thế kết luận Clip vô dụng, đúng lúc Clip chiếm
// 60% nội dung. Giờ luôn phân giải ra post id thật.
//
// LỖI A-11 ĐÃ SỬA: bản cũ đăng qua /videos → ra video thường, KHÔNG vào luồng
// phân phối Reels. Toàn bộ lý do đổi lên 3 Clip/ngày là để ăn reach Reels. Giờ
// dùng /video_reels (luồng 3 bước: khởi tạo → tải lên → publish).
//
// LỖI A-12: post_impressions bị Meta khai tử 15/11/2025, thay bằng họ "views".
// Giờ thử lần lượt nhiều tên metric và dùng cái nào Facebook còn trả về.
// ============================================================================
import { requireEnv, optionalEnv, DRY_RUN } from "./cau-hinh.mjs";
import { ghiCanhBao } from "./canh-bao.mjs";

export const FB_VER = optionalEnv("FB_API_VERSION", "v23.0");

const pageId = () => requireEnv("FB_PAGE_ID");
const token = () => requireEnv("FB_PAGE_ACCESS_TOKEN");

async function ok(res, nhan) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${nhan} lỗi HTTP ${res.status}: ${JSON.stringify(data).slice(0, 600)}`);
  return data;
}

// ==================== ĐĂNG ẢNH ====================
export async function dangAnh(caption, imageBuffer) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ đăng ảnh ${imageBuffer.length} byte, caption ${caption.length} ký tự`);
    return { postId: "dry-run-photo", permalink: "https://facebook.com/dry-run" };
  }
  const form = new FormData();
  form.append("caption", caption);
  form.append("access_token", token());
  form.append("source", new Blob([imageBuffer], { type: "image/jpeg" }), "post.jpg");
  const data = await ok(
    await fetch(`https://graph.facebook.com/${FB_VER}/${pageId()}/photos`, { method: "POST", body: form }),
    "Facebook /photos"
  );
  const postId = data.post_id || data.id;
  return { postId, permalink: await layPermalink(postId) };
}

// ==================== ĐĂNG REELS ====================
// Luồng 3 bước bắt buộc của Meta. Phức tạp hơn /videos nhưng đây là điều kiện
// để clip vào luồng phân phối Reels.
export async function dangReels(caption, videoBuffer) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ đăng Reels ${videoBuffer.length} byte, caption ${caption.length} ký tự`);
    return { postId: "dry-run-reel", videoId: "dry-run", permalink: "https://facebook.com/dry-run" };
  }

  // Bước 1 — khởi tạo phiên tải lên
  const khoiTao = await ok(
    await fetch(`https://graph.facebook.com/${FB_VER}/${pageId()}/video_reels`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upload_phase: "start", access_token: token() }),
    }),
    "Reels bước 1 (khởi tạo)"
  );
  const videoId = khoiTao.video_id;
  const uploadUrl = khoiTao.upload_url;
  if (!videoId || !uploadUrl) throw new Error("Reels bước 1 không trả về video_id/upload_url.");

  // Bước 2 — tải nội dung video lên
  const resUp = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token()}`,
      offset: "0",
      file_size: String(videoBuffer.length),
      "Content-Type": "application/octet-stream",
    },
    body: videoBuffer,
  });
  await ok(resUp, "Reels bước 2 (tải lên)");

  // Bước 3 — publish
  const params = new URLSearchParams({
    access_token: token(),
    video_id: videoId,
    upload_phase: "finish",
    video_state: "PUBLISHED",
    description: caption.slice(0, 2200),
  });
  await ok(
    await fetch(`https://graph.facebook.com/${FB_VER}/${pageId()}/video_reels?${params}`, { method: "POST" }),
    "Reels bước 3 (publish)"
  );

  // Meta cần vài giây xử lý trước khi post id tồn tại.
  let postId = null;
  for (let i = 0; i < 6 && !postId; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    postId = await layPostIdCuaVideo(videoId);
  }
  if (!postId) {
    ghiCanhBao({
      muc: "vua", nguon: "Facebook",
      viec: "Reels đã đăng nhưng chưa lấy được post id",
      chiTiet: `video_id ${videoId} — báo cáo sẽ không đo được bài này cho tới khi bổ sung tay.`,
    });
  }
  return { postId: postId || videoId, videoId, permalink: await layPermalink(postId || videoId) };
}

// Đây chính là chỗ bản cũ sai: phải hỏi thêm post_id, không dùng thẳng video id.
async function layPostIdCuaVideo(videoId) {
  try {
    const data = await ok(
      await fetch(`https://graph.facebook.com/${FB_VER}/${videoId}?fields=post_id&access_token=${token()}`),
      "Facebook lấy post_id của video"
    );
    return data.post_id || null;
  } catch {
    return null;
  }
}

async function layPermalink(id) {
  try {
    const res = await fetch(`https://graph.facebook.com/${FB_VER}/${id}?fields=permalink_url&access_token=${token()}`);
    const data = await res.json();
    return data.permalink_url ? `https://www.facebook.com${data.permalink_url}` : `https://www.facebook.com/${id}`;
  } catch {
    return `https://www.facebook.com/${id}`;
  }
}

// ==================== BÌNH LUẬN ĐẦU TIÊN ====================
// Link /quiz đặt ở bình luận chứ không trong caption — Facebook giảm reach bài
// có link ngoài trong caption.
export async function dangBinhLuan(postId, noiDung) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] sẽ bình luận vào ${postId}: ${noiDung.slice(0, 120)}`);
    return { id: "dry-run-comment" };
  }
  const form = new URLSearchParams({ message: noiDung, access_token: token() });
  return ok(
    await fetch(`https://graph.facebook.com/${FB_VER}/${postId}/comments`, { method: "POST", body: form }),
    "Facebook đăng bình luận"
  );
}

// ==================== SỐ LIỆU ====================
// Meta đổi tên metric khá thường xuyên. Thay vì khoá cứng một tên rồi âm thầm
// trả về 0 (đúng cái đã xảy ra với post_impressions), thử lần lượt và dùng cái
// nào còn sống.
const TEN_METRIC_REACH = ["post_impressions_unique", "post_impressions", "post_video_views", "post_media_view"];

export async function laySoLieuBai(postId) {
  const m = { reach: 0, tuongTac: 0, like: 0, binhLuan: 0, chiaSe: 0, click: 0, metricDaDung: "" };

  try {
    const data = await ok(
      await fetch(
        `https://graph.facebook.com/${FB_VER}/${postId}?fields=reactions.summary(true),comments.summary(true),shares&access_token=${token()}`
      ),
      `Facebook tương tác ${postId}`
    );
    m.like = data?.reactions?.summary?.total_count || 0;
    m.binhLuan = data?.comments?.summary?.total_count || 0;
    m.chiaSe = data?.shares?.count || 0;
    m.tuongTac = m.like + m.binhLuan + m.chiaSe;
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Facebook", viec: "Không lấy được tương tác", chiTiet: `${postId}: ${err.message}` });
  }

  for (const ten of TEN_METRIC_REACH) {
    try {
      const data = await ok(
        await fetch(`https://graph.facebook.com/${FB_VER}/${postId}/insights?metric=${ten}&access_token=${token()}`),
        `Facebook insights ${ten}`
      );
      const gt = data?.data?.[0]?.values?.[0]?.value;
      if (typeof gt === "number" && gt > 0) { m.reach = gt; m.metricDaDung = ten; break; }
    } catch { /* metric này chết rồi, thử tên tiếp theo */ }
  }
  if (!m.metricDaDung) {
    ghiCanhBao({
      muc: "vua", nguon: "Facebook",
      viec: "Không metric reach nào còn sống",
      chiTiet: `Đã thử: ${TEN_METRIC_REACH.join(", ")}. Cần tra lại tài liệu Graph API và cập nhật TEN_METRIC_REACH.`,
    });
  }

  try {
    const data = await ok(
      await fetch(`https://graph.facebook.com/${FB_VER}/${postId}/insights?metric=post_clicks&access_token=${token()}`),
      "Facebook post_clicks"
    );
    m.click = data?.data?.[0]?.values?.[0]?.value || 0;
  } catch { /* không sao — click thật đo bằng UTM ở landing page */ }

  return m;
}

export async function layBinhLuanGanDay({ soBai = 10, soBinhLuanMoiBai = 20 } = {}) {
  const posts = await ok(
    await fetch(`https://graph.facebook.com/${FB_VER}/${pageId()}/posts?fields=id&limit=${soBai}&access_token=${token()}`),
    "Facebook /posts"
  );
  const tatCa = [];
  for (const p of posts.data || []) {
    try {
      const cs = await ok(
        await fetch(`https://graph.facebook.com/${FB_VER}/${p.id}/comments?fields=message&limit=${soBinhLuanMoiBai}&access_token=${token()}`),
        `Facebook /comments ${p.id}`
      );
      for (const c of cs.data || []) if (c.message) tatCa.push(c.message);
    } catch { /* bỏ qua bài lỗi, không làm hỏng cả bước */ }
  }
  return tatCa;
}
