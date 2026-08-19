// ============================================================================
// WEBHOOK TELEGRAM — deploy lên Vercel (project RIÊNG, không dùng chung với
// landing page, để hỏng gì cũng không đụng tới trang đang chạy).
//
// Nhận hai chiều:
//   Telegram → đây : nút bấm và tin trả lời của Âu Dương
//   Notion   → đây : webhook page.properties_updated, để sửa lại tin Telegram cũ
//                    khi Âu Dương xử trên Notion thay vì bấm nút
//
// KHÔNG lưu trữ gì. Notion giữ toàn bộ trạng thái; đây chỉ là hộp thư trung
// chuyển. Vì vậy không có cơ sở dữ liệu mới nào, không có chỗ nào để dữ liệu bị
// mất hay rò rỉ.
//
// BIẾN MÔI TRƯỜNG cần đặt trong Vercel:
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_SECRET
//   NOTION_TOKEN, NOTION_DS_NOI_DUNG, NOTION_DS_KHO_TIEU_DE
//   GITHUB_TOKEN, GITHUB_REPO   (vd auduong33/carrer-map — để gọi job viết lại)
// ============================================================================

const TG = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || "");
const SECRET = process.env.TELEGRAM_SECRET || "";
const NOTION = process.env.NOTION_TOKEN;
const DS_NOI_DUNG = process.env.NOTION_DS_NOI_DUNG;
const DS_KHO_TIEU_DE = process.env.NOTION_DS_KHO_TIEU_DE;
const GH_TOKEN = process.env.GITHUB_TOKEN;
const GH_REPO = process.env.GITHUB_REPO;

const TT = {
  choDuyetNoiDung: "Chờ duyệt nội dung",
  choVietLai: "Chờ viết lại",
  daDuyet: "Đã duyệt",
  daDang: "Đã đăng",
  bo: "Bỏ",
};

// Nhớ ý định của lần bấm nút gần nhất — để phân biệt "gợi ý sửa" với "dán bản
// thay thế". Cả hai đều là nhắn text, máy không tự đoán được. Bộ nhớ này sống
// trong RAM của function; mất cũng không sao, chỉ cần bấm nút lại.
const yDinh = new Map();

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("ok");

  // Chỉ nhận đúng nguồn. Không có mấy lớp này thì ai biết URL cũng duyệt bài hộ.
  const tuTelegram = req.headers["x-telegram-bot-api-secret-token"];
  const tuNotion = req.headers["x-notion-signature"];
  if (tuTelegram) {
    if (SECRET && tuTelegram !== SECRET) return res.status(401).send("sai secret");
    try { await xuLyTelegram(req.body); } catch (e) { console.error(e); }
    return res.status(200).send("ok");
  }
  if (tuNotion) {
    try { await xuLyNotion(req.body); } catch (e) { console.error(e); }
    return res.status(200).send("ok");
  }
  return res.status(400).send("không rõ nguồn");
}

// ==================== TELEGRAM ====================
async function xuLyTelegram(body) {
  if (body?.callback_query) return xuLyNutBam(body.callback_query);
  if (body?.message?.text) return xuLyTinNhan(body.message);
}

async function xuLyNutBam(cq) {
  if (String(cq.message?.chat?.id) !== CHAT_ID) return;
  const [hanhDong, thamSo] = String(cq.data || "").split(":");
  const messageId = cq.message.message_id;

  if (hanhDong === "okall") {
    const ds = await timTheoNgay(thamSo);
    for (const p of ds) await datTrangThai(p.id, TT.daDuyet);
    await traLoiNut(cq.id, `Đã duyệt ${ds.length} bài`);
    await suaTin(messageId, `✅ <b>Đã duyệt cả lô ${thamSo}</b> — ${ds.length} bài sẽ lên đúng khung giờ.`);
    return;
  }

  const pageId = themGach(thamSo);
  const hienTai = await docTrangThai(pageId);

  // Đã đăng rồi thì mọi nút đều tắt — không đảo ngược được.
  if (hienTai === TT.daDang) {
    await traLoiNut(cq.id, "Bài này đã lên sóng rồi, không sửa được nữa.");
    await suaTin(messageId, `${cq.message.text}\n\n✅ <i>Đã lên sóng</i>`, true);
    return;
  }

  switch (hanhDong) {
    case "ok":
      await datTrangThai(pageId, TT.daDuyet);
      await traLoiNut(cq.id, "Đã duyệt");
      await suaTin(messageId, `${cq.message.text}\n\n✅ <i>Đã duyệt — sẽ lên đúng khung giờ</i>`, true);
      break;

    case "fix":
      yDinh.set(CHAT_ID, { kieu: "goiy", pageId, messageId });
      await traLoiNut(cq.id, "Nhắn cho tôi biết cần sửa gì");
      await guiTin("✏️ Nhắn <b>lời dặn</b> cần sửa gì (ví dụ: <i>mở bài gắt hơn, bỏ đoạn số liệu</i>). Tôi viết lại rồi gửi bản mới.");
      break;

    case "own":
      yDinh.set(CHAT_ID, { kieu: "thaythe", pageId, messageId });
      await traLoiNut(cq.id, "Dán caption mới vào đây");
      await guiTin("📝 Dán <b>toàn văn caption mới</b>. Tôi ghi đè và duyệt luôn, không viết lại.");
      break;

    case "no":
      await boBai(pageId);
      await traLoiNut(cq.id, "Đã bỏ, chủ đề về kho để dành");
      await suaTin(messageId, `${cq.message.text}\n\n🗑 <i>Đã bỏ — chủ đề về kho, tuần sau dùng lại bằng góc nhìn khác</i>`, true);
      break;
  }
}

async function xuLyTinNhan(msg) {
  if (String(msg.chat.id) !== CHAT_ID) return;
  const y = yDinh.get(CHAT_ID);

  // Không đang chờ gì thì coi như đây là câu trả lời "mục tiêu tuần tới".
  if (!y) {
    await luuMucTieuTuan(msg.text);
    await guiTin(`🎯 Đã ghi mục tiêu tuần: <i>${msg.text}</i>\nKế hoạch sáng mai sẽ bám theo.`);
    return;
  }

  yDinh.delete(CHAT_ID);
  if (y.kieu === "goiy") {
    await capNhat(y.pageId, {
      "Gợi ý sửa": rich(msg.text),
      "Trạng thái": { select: { name: TT.choVietLai } },
    });
    await goiVietLai();
    await guiTin("🔁 Đã nhận. Đang viết lại, khoảng 1–2 phút nữa tôi gửi bản mới.");
  } else {
    await capNhat(y.pageId, {
      Caption: rich(msg.text),
      "Trạng thái": { select: { name: TT.daDuyet } },
    });
    await guiTin("📝 Đã ghi đè caption và duyệt. Bài sẽ lên đúng khung giờ đã lên lịch.");
  }
}

// ==================== NOTION → TELEGRAM ====================
// Âu Dương xử trên Notion thì tin nhắn Telegram cũ vẫn còn nút sáng đèn. Không
// nguy hiểm, nhưng gây phân vân. Nhận webhook để sửa lại tin cho khớp.
async function xuLyNotion(body) {
  if (body?.verification_token) {
    console.log("Notion verification token:", body.verification_token);
    return;
  }
  const pageId = body?.entity?.id;
  if (!pageId) return;
  const tt = await docTrangThai(pageId);
  if (!tt) return;
  const nhan = { [TT.daDuyet]: "✅ Đã duyệt trên Notion", [TT.bo]: "🗑 Đã bỏ trên Notion", [TT.daDang]: "✅ Đã lên sóng" }[tt];
  if (nhan) await guiTin(`${nhan} — <i>${pageId.slice(0, 8)}</i>`);
}

// ==================== NOTION API ====================
const hdrNotion = () => ({
  Authorization: `Bearer ${NOTION}`,
  "Notion-Version": "2025-09-03",
  "Content-Type": "application/json",
});
const rich = (t) => ({ rich_text: [{ type: "text", text: { content: String(t).slice(0, 1900) } }] });
const themGach = (s) => `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;

async function capNhat(pageId, properties) {
  const r = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
    method: "PATCH", headers: hdrNotion(), body: JSON.stringify({ properties }),
  });
  if (!r.ok) console.error("Notion cập nhật lỗi", await r.text());
}
const datTrangThai = (pageId, ten) => capNhat(pageId, { "Trạng thái": { select: { name: ten } } });

async function docTrangThai(pageId) {
  const r = await fetch(`https://api.notion.com/v1/pages/${pageId}`, { headers: hdrNotion() });
  if (!r.ok) return null;
  const d = await r.json();
  return d?.properties?.["Trạng thái"]?.select?.name || null;
}

async function timTheoNgay(ngay) {
  const r = await fetch(`https://api.notion.com/v1/data_sources/${DS_NOI_DUNG}/query`, {
    method: "POST", headers: hdrNotion(),
    body: JSON.stringify({
      filter: { and: [
        { property: "Ngày đăng", date: { equals: ngay } },
        { property: "Trạng thái", select: { equals: TT.choDuyetNoiDung } },
      ] },
      page_size: 100,
    }),
  });
  if (!r.ok) return [];
  return (await r.json()).results || [];
}

// Bỏ bài: chuyển chủ đề về kho để dành, mang theo GÓC NHÌN đã dùng để tuần sau
// bắt buộc đổi sang góc khác.
async function boBai(pageId) {
  await datTrangThai(pageId, TT.bo);
  if (!DS_KHO_TIEU_DE) return;
  try {
    const r = await fetch(`https://api.notion.com/v1/pages/${pageId}`, { headers: hdrNotion() });
    const p = (await r.json())?.properties || {};
    const lay = (k, t) => (t === "title" ? (p[k]?.title || []) : (p[k]?.rich_text || [])).map((x) => x.plain_text).join("");
    await fetch(`https://api.notion.com/v1/pages`, {
      method: "POST", headers: hdrNotion(),
      body: JSON.stringify({
        parent: { type: "data_source_id", data_source_id: DS_KHO_TIEU_DE },
        properties: {
          "Tiêu đề": { title: [{ type: "text", text: { content: lay("Tiêu đề", "title") || "(không tên)" } }] },
          "Mục tiêu": p["Mục tiêu"] || { select: null },
          "Góc nhìn": p["Góc nhìn"] || { select: null },
          "Chất liệu nguồn": rich(lay("Chất liệu nguồn")),
          "Số lần bị bỏ": { number: 1 },
        },
      }),
    });
  } catch (e) { console.error("Không đưa được về kho tiêu đề", e); }
}

async function luuMucTieuTuan(text) {
  const ds = process.env.NOTION_DS_CAU_HINH_TUAN;
  if (!ds) return;
  const r = await fetch(`https://api.notion.com/v1/data_sources/${ds}/query`, {
    method: "POST", headers: hdrNotion(), body: JSON.stringify({ page_size: 1 }),
  });
  const row = (await r.json())?.results?.[0];
  if (row) await capNhat(row.id, { "Mục tiêu / chủ đề trọng tâm tuần này": rich(text) });
}

// ==================== GỌI GITHUB ====================
// Viết lại chạy trên GitHub Actions chứ không ở đây — để toàn bộ quy tắc văn
// phong nằm đúng một chỗ, không nhân đôi sang Vercel rồi có ngày lệch nhau.
async function goiVietLai() {
  if (!GH_TOKEN || !GH_REPO) return;
  await fetch(`https://api.github.com/repos/${GH_REPO}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ event_type: "viet-lai" }),
  });
}

// ==================== TELEGRAM API ====================
async function guiTin(text) {
  await fetch(`https://api.telegram.org/bot${TG}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
}
async function suaTin(messageId, text, boNut = false) {
  await fetch(`https://api.telegram.org/bot${TG}/editMessageText`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID, message_id: messageId, text: text.slice(0, 4000),
      parse_mode: "HTML", disable_web_page_preview: true,
      ...(boNut ? { reply_markup: { inline_keyboard: [] } } : {}),
    }),
  });
}
async function traLoiNut(id, text) {
  await fetch(`https://api.telegram.org/bot${TG}/answerCallbackQuery`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: id, text }),
  });
}
