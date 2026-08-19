// ============================================================================
// TIỆN ÍCH — KIỂM KẾT NỐI
//
// Chạy một lần, biết ngay chỗ nào hỏng. Sinh ra sau sự cố 19/8: workflow Kế hoạch
// báo Success nhưng tạo 0 dòng, và không có cách nào biết là do khoá Gemini, do
// quyền Notion, hay do bảng chưa chia sẻ cho integration.
//
// Chỉ ĐỌC, không ghi gì. Chạy bao nhiêu lần cũng được.
//   node scripts/tien-ich/kiem-ket-noi.mjs
// ============================================================================
import { DS, NGAN_SACH_TOKEN, optionalEnv } from "../lib/cau-hinh.mjs";
import { MODEL_VAN_BAN, MODEL_TTS, MODEL_ANH, MUC_SUY_NGHI } from "../lib/gemini.mjs";

const NOTION_VERSION = "2025-09-03";
const ket = [];
let soHong = 0;

function bao(ten, ok, chiTiet) {
  ket.push({ ten, ok, chiTiet });
  if (!ok) soHong++;
  console.log(`${ok ? "✅" : "❌"} ${ten.padEnd(34)} ${chiTiet}`);
}

// ==================== BIẾN MÔI TRƯỜNG ====================
function kiemBien() {
  console.log("\n─── 1. Biến môi trường ───");
  const batBuoc = ["NOTION_TOKEN", "GEMINI_API_KEY"];
  const nenCo = ["FB_PAGE_ID", "FB_PAGE_ACCESS_TOKEN", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"];
  for (const t of batBuoc) {
    const v = process.env[t] || "";
    bao(t, !!v, v ? `có (${v.length} ký tự, …${v.slice(-4)})` : "THIẾU — mọi agent sẽ hỏng");
  }
  for (const t of nenCo) {
    const v = process.env[t] || "";
    if (v) bao(t, true, `có (${v.length} ký tự, …${v.slice(-4)})`);
    else console.log(`⚪ ${t.padEnd(34)} chưa đặt — phần liên quan sẽ bị bỏ qua, không phải lỗi`);
  }
}

// ==================== NOTION ====================
async function kiemNotion() {
  console.log("\n─── 2. Notion: token + quyền đọc từng bảng ───");
  const token = process.env.NOTION_TOKEN;
  if (!token) return bao("Notion", false, "không có NOTION_TOKEN, bỏ qua");

  const h = {
    Authorization: `Bearer ${token}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };

  const ten = {
    khoChuDe: "0 · Kho chủ đề", keHoachTuan: "1 · Kế hoạch tuần",
    choViet: "2 · Chờ viết", noiDung: "3 · Nội dung tuần này",
    khoTieuDe: "4 · Kho tiêu đề", chiThi: "5 · Chỉ thị",
    goiYSua: "6 · Gợi ý sửa", luuTru: "7 · Lưu trữ",
    cauHinhTuan: "Cấu hình tuần",
  };

  for (const [khoa, id] of Object.entries(DS)) {
    const nhan = `Notion ${ten[khoa] || khoa}`;
    if (!id) { bao(nhan, false, "chưa có ID"); continue; }
    try {
      const res = await fetch(`https://api.notion.com/v1/data_sources/${id}/query`, {
        method: "POST", headers: h, body: JSON.stringify({ page_size: 1 }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404) {
        bao(nhan, false, "404 — bảng chưa được chia sẻ cho integration (⋯ → Connections)");
      } else if (res.status === 401) {
        bao(nhan, false, "401 — NOTION_TOKEN sai hoặc đã bị thu hồi");
      } else if (!res.ok) {
        bao(nhan, false, `HTTP ${res.status}: ${JSON.stringify(data).slice(0, 160)}`);
      } else {
        const soCot = Object.keys(data.results?.[0]?.properties || {}).length;
        bao(nhan, true, data.results?.length
          ? `đọc được · ${soCot} cột · có dữ liệu`
          : "đọc được · bảng đang rỗng");
      }
    } catch (err) {
      bao(nhan, false, `không gọi được: ${err.message}`);
    }
  }
}

// ==================== GEMINI ====================
async function kiemGemini() {
  console.log("\n─── 3. Gemini: khoá, model, và bẫy token suy nghĩ ───");
  const key = process.env.GEMINI_API_KEY;
  if (!key) return bao("Gemini", false, "không có GEMINI_API_KEY, bỏ qua");

  // Model có tồn tại không — trả lời trước cả câu hỏi khoá còn hạn không.
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_VAN_BAN}?key=${key}`
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 || res.status === 403) {
      bao("Gemini khoá API", false, `HTTP ${res.status} — khoá sai/hết hạn/chưa bật API: ${JSON.stringify(data?.error?.message || data).slice(0, 200)}`);
      return;
    }
    if (res.status === 404) {
      bao("Gemini model văn bản", false, `"${MODEL_VAN_BAN}" không tồn tại — đặt secret GEMINI_TEXT_MODEL sang tên model khác`);
    } else if (!res.ok) {
      bao("Gemini model văn bản", false, `HTTP ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    } else {
      bao("Gemini model văn bản", true, `${MODEL_VAN_BAN} · trần đầu ra ${data.outputTokenLimit || "?"} token`);
    }
  } catch (err) {
    bao("Gemini model văn bản", false, `không gọi được: ${err.message}`);
    return;
  }

  for (const [nhan, model] of [["Gemini model ảnh", MODEL_ANH], ["Gemini model giọng đọc", MODEL_TTS]]) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}?key=${key}`);
      bao(nhan, res.ok, res.ok ? model : `"${model}" trả HTTP ${res.status} — tên model có thể đã đổi`);
    } catch (err) {
      bao(nhan, false, `không gọi được: ${err.message}`);
    }
  }

  // Tên trường điều khiển mức suy nghĩ đã đổi vài lần giữa các đời API. Dò xem
  // bản API đang chạy nhận dạng nào, rồi in ra để khỏi phải đoán.
  const goiThu = async (generationConfig) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_VAN_BAN}:generateContent?key=${key}`,
      {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Trả về đúng JSON này, không thêm gì: {"tieuDe":["thử kết nối"]}' }] }],
          generationConfig,
        }),
      }
    );
    return { res, data: await res.json().catch(() => ({})) };
  };

  const nen = { maxOutputTokens: NGAN_SACH_TOKEN.tieuDe, temperature: 1.0 };

  // Dò xem bản API đang chạy nhận tên trường nào. ĐÂY LÀ THĂM DÒ, KHÔNG PHẢI PHÉP THỬ
  // ĐẬU/RỚT: hai dạng thinking loại trừ nhau, kiểu gì cũng có một dạng bị từ chối.
  // Tính nó là lỗi thì lần chạy nào cũng đỏ. Chỉ in ra để biết, không đếm vào kết quả.
  console.log("   (thăm dò tên trường — có dạng bị từ chối là bình thường)");
  for (const [nhan, them] of [
    ["thinkingConfig.thinkingLevel", { thinkingConfig: { thinkingLevel: MUC_SUY_NGHI } }],
    ["thinking_level (phẳng)", { thinking_level: MUC_SUY_NGHI }],
    ["responseMimeType JSON", { responseMimeType: "application/json" }],
  ]) {
    try {
      const { res, data } = await goiThu({ ...nen, ...them });
      console.log(`   ${res.ok ? "◎ nhận  " : "◌ từ chối"} ${nhan.padEnd(30)} ${
        res.ok ? "" : `HTTP ${res.status}: ${String(data?.error?.message || "").slice(0, 110)}`}`);
    } catch (err) {
      console.log(`   ◌ lỗi     ${nhan.padEnd(30)} ${err.message}`);
    }
  }

  // Lệnh thật, đúng cấu hình mà agent Kế hoạch dùng. Đây là phép thử quan trọng
  // nhất: nó tái hiện chính xác thứ đã hỏng hôm 19/8.
  try {
    const { res, data } = await goiThu(nen);
    if (!res.ok) {
      bao("Gemini lệnh thật", false, `HTTP ${res.status}: ${JSON.stringify(data?.error?.message || data).slice(0, 250)}`);
      return;
    }
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p) => p.text).filter(Boolean).join("");
    const nghi = data?.usageMetadata?.thoughtsTokenCount || 0;
    const ra = data?.usageMetadata?.candidatesTokenCount || 0;
    if (!text) {
      bao("Gemini lệnh thật", false,
        `trả về 0 ký tự · finishReason=${cand?.finishReason} · phần suy nghĩ ăn ${nghi}/${NGAN_SACH_TOKEN.tieuDe} token ` +
        `→ ĐÂY LÀ LỖI ĐÃ LÀM KẾ HOẠCH TẠO 0 DÒNG. Nâng NGAN_SACH_TOKEN hoặc hạ GEMINI_THINKING_LEVEL.`);
    } else {
      bao("Gemini lệnh thật", true,
        `OK · suy nghĩ ${nghi} token + đầu ra ${ra} token / trần ${NGAN_SACH_TOKEN.tieuDe} · mức nghĩ "${MUC_SUY_NGHI}"`);
      if (nghi > NGAN_SACH_TOKEN.tieuDe * 0.6) {
        console.log(`   ⚠️  Phần suy nghĩ đã ăn hơn 60% trần. Bài thật dài hơn câu thử này — nên nâng trần thêm.`);
      }
    }
  } catch (err) {
    bao("Gemini lệnh thật", false, `không gọi được: ${err.message}`);
  }
}

// ==================== FACEBOOK ====================
async function kiemFacebook() {
  console.log("\n─── 4. Facebook Page ───");
  const id = process.env.FB_PAGE_ID, tok = process.env.FB_PAGE_ACCESS_TOKEN;
  if (!id || !tok) return console.log("⚪ Facebook                          chưa đặt secret, bỏ qua");
  const ver = optionalEnv("FB_VER", "v23.0");
  try {
    const res = await fetch(`https://graph.facebook.com/${ver}/${id}?fields=name,fan_count&access_token=${tok}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      bao("Facebook Page", false, `HTTP ${res.status}: ${JSON.stringify(data?.error?.message || data).slice(0, 200)}`);
    } else {
      bao("Facebook Page", true, `${data.name} · ${data.fan_count ?? "?"} người theo dõi`);
    }
  } catch (err) {
    bao("Facebook Page", false, `không gọi được: ${err.message}`);
  }
}

// ==================== TELEGRAM ====================
async function kiemTelegram() {
  console.log("\n─── 5. Telegram ───");
  const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!tok) return console.log("⚪ Telegram                          chưa đặt TELEGRAM_BOT_TOKEN — mọi cảnh báo sẽ RƠI VÀO HƯ KHÔNG");
  try {
    const res = await fetch(`https://api.telegram.org/bot${tok}/getMe`);
    const data = await res.json().catch(() => ({}));
    bao("Telegram bot", !!data.ok, data.ok ? `@${data.result?.username}` : `${JSON.stringify(data).slice(0, 180)}`);
  } catch (err) {
    bao("Telegram bot", false, `không gọi được: ${err.message}`);
  }
  if (!chat) return console.log("⚪ TELEGRAM_CHAT_ID                  chưa đặt — bot có nhưng không biết nhắn cho ai");
  try {
    const res = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: "✅ Kiểm kết nối: bot nhắn được vào đúng đây." }),
    });
    const data = await res.json().catch(() => ({}));
    bao("Telegram gửi thử", !!data.ok, data.ok ? "đã gửi — mở Telegram xem có tin không" : JSON.stringify(data).slice(0, 200));
  } catch (err) {
    bao("Telegram gửi thử", false, `không gọi được: ${err.message}`);
  }
}

// ==================== CHẠY ====================
console.log("KIỂM KẾT NỐI — chỉ đọc, không ghi gì.");
kiemBien();
await kiemNotion();
await kiemGemini();
await kiemFacebook();
await kiemTelegram();

console.log("\n" + "═".repeat(70));
if (soHong === 0) {
  console.log(`✅ ${ket.length} phép thử, không có lỗi. Chạy Kế hoạch được rồi.`);
} else {
  console.log(`❌ ${soHong}/${ket.length} phép thử hỏng. Sửa hết rồi hãy chạy agent — xem dòng ❌ ở trên.`);
  process.exit(1);
}
