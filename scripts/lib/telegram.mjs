// ============================================================================
// TELEGRAM — gửi tin, sửa tin tại chỗ, gửi lô duyệt kèm nút bấm.
// Phần NHẬN nút bấm nằm ở api/telegram.js (chạy trên Vercel), không phải ở đây.
// ============================================================================
import { optionalEnv, DRY_RUN } from "./cau-hinh.mjs";

const TOKEN = optionalEnv("TELEGRAM_BOT_TOKEN", "");
const CHAT_ID = optionalEnv("TELEGRAM_CHAT_ID", "");

export const telegramSanSang = Boolean(TOKEN && CHAT_ID);

async function goi(method, body) {
  if (DRY_RUN) {
    console.log(`   [DRY_RUN] Telegram ${method}: ${JSON.stringify(body).slice(0, 400)}`);
    return { ok: true, result: { message_id: 0 } };
  }
  if (!telegramSanSang) {
    console.warn(`   (Bỏ qua Telegram ${method} — chưa đặt TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID)`);
    return null;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, ...body }),
    });
    const data = await res.json();
    if (!data.ok) {
      console.warn(`   (Telegram ${method} thất bại: ${JSON.stringify(data).slice(0, 300)})`);
      return null;
    }
    return data;
  } catch (err) {
    // Telegram hỏng KHÔNG bao giờ được làm sập agent — nó chỉ là kênh báo.
    console.warn(`   (Telegram ${method} lỗi mạng: ${err.message})`);
    return null;
  }
}

export async function guiTin(text, { nutBam, imLang = false } = {}) {
  const r = await goi("sendMessage", {
    text: text.slice(0, 4000),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    disable_notification: imLang,
    ...(nutBam ? { reply_markup: { inline_keyboard: nutBam } } : {}),
  });
  return r?.result?.message_id || null;
}

// Sửa tin đã gửi. Telegram KHÔNG đẩy thông báo mới khi sửa — đúng thứ cần cho
// bảng tin hôm nay: cập nhật liên tục suốt ngày mà không làm phiền.
export async function suaTin(messageId, text, { nutBam } = {}) {
  if (!messageId) return null;
  return goi("editMessageText", {
    message_id: messageId,
    text: text.slice(0, 4000),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(nutBam ? { reply_markup: { inline_keyboard: nutBam } } : {}),
  });
}

export async function ghimTin(messageId) {
  if (!messageId) return null;
  return goi("pinChatMessage", { message_id: messageId, disable_notification: true });
}

// ==================== BẢNG TIN HÔM NAY ====================
const BIEU_TUONG = {
  daDang: "✅", choGio: "⏳", chuaDuyet: "⚠️", biLo: "❌", khongCo: "—", dangDang: "🔄",
};

export function dungBangTinHomNay(ngayStr, dong) {
  const soLen = dong.filter((d) => d.trangThai === "daDang").length;
  const dau = `📅 <b>HÔM NAY ${ngayStr}</b> · ${soLen}/${dong.length} đã lên sóng\n`;
  const than = dong
    .map((d) => {
      const bt = BIEU_TUONG[d.trangThai] || "•";
      const dinhDang = d.dinhDang === "Clip" ? "🎬" : "📄";
      const ten = (d.tieuDe || "(chưa có tiêu đề)").slice(0, 46);
      const duoi = d.link
        ? ` · <a href="${d.link}">xem bài</a>`
        : d.ghiChu
        ? ` · ${d.ghiChu}`
        : "";
      return `${bt} ${d.gio} ${dinhDang} "${ten}"${duoi}`;
    })
    .join("\n");
  return `${dau}\n${than}`;
}

// ==================== LÔ DUYỆT NỘI DUNG ====================
// 22/8 — theo yêu cầu Âu Dương: Telegram chỉ còn để XEM/BÁO, không bấm nút nữa.
// Mọi thao tác (duyệt, bỏ, sửa caption, sửa thẻ chữ) đều làm trực tiếp trên
// Notion bằng cách đổi cột "Trạng thái" hoặc sửa thẳng nội dung. Trả về null
// để guiTin không gắn nút bấm nào vào tin nhắn.
export function nutDuyet(pageId) {
  return null;
}

export function dungTinDuyet(bai) {
  const dinhDang = bai.dinhDang === "Clip" ? "🎬 CLIP" : "📄 BÀI VIẾT";
  const dong = [
    `${dinhDang} · ${bai.ngayDang} ${bai.gioDang}`,
    `<i>Mục tiêu ${bai.mucTieu} · Góc nhìn: ${bai.gocNhin}</i>`,
    "",
    `<b>${bai.tieuDe}</b>`,
    "",
    bai.caption,
  ];
  if (bai.theChu) dong.push("", "———— THẺ CHỮ ————", bai.theChu.slice(0, 700));
  if (bai.canCu) dong.push("", `<i>Căn cứ: ${bai.canCu}</i>`);
  return dong.join("\n");
}

export async function guiLoDuyet(danhSach, tieuDeLo) {
  if (danhSach.length === 0) return;
  await guiTin(`📬 <b>${tieuDeLo}</b> — ${danhSach.length} bài chờ duyệt trên Notion (bảng "3 · Nội dung tuần này")`);
  for (const bai of danhSach) {
    await guiTin(dungTinDuyet(bai));
  }
}
