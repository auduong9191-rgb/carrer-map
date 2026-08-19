// ============================================================================
// GEMINI + ĐIỀU PHỐI
//
// MỌI lệnh gọi Gemini trong hệ thống đều đi qua file này. Không file nào được
// gọi thẳng API Gemini.
//
// Điều phối làm bốn việc, đúng bốn việc:
//   1. Đặt maxOutputTokens tường minh theo loại nội dung
//   2. Kiểm finishReason — bị cắt ngang thì NÉM LỖI, không âm thầm trả về text dở
//   3. Kiểm đủ trường bắt buộc — JSON parse được nhưng thiếu trường cũng là lỗi
//   4. Thử lại đúng 1 lần, vẫn lỗi thì gắn cờ cảnh báo
//
// LỖI A-1: geminiGenerateText cũ không kiểm finishReason, không đặt
// maxOutputTokens, không retry. Gemini dừng giữa chừng thì hàm vẫn nối các phần
// đã nhận và trả về như thể hoàn chỉnh. Đây là gốc của cả hai triệu chứng
// "bài cụt giữa chừng" và "ảnh sai phong cách".
//
// LỖI A-8: extractJson cũ cắt từ dấu mở đầu tới dấu đóng CUỐI CÙNG. Nếu Gemini
// dừng ngay sau một object con, chuỗi vẫn hợp lệ cú pháp → JSON.parse chạy trót
// lọt → thiếu hẳn các trường sau mà không một cảnh báo nào.
// ============================================================================
import { requireEnv, optionalEnv } from "./cau-hinh.mjs";
import { ghiCanhBao } from "./canh-bao.mjs";

export const MODEL_VAN_BAN = optionalEnv("GEMINI_TEXT_MODEL", "gemini-3.6-flash");
export const MODEL_ANH = optionalEnv("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-image");
export const MODEL_TTS = optionalEnv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts");
export const GIONG_DOC = optionalEnv("GEMINI_TTS_VOICE", "Kore");

class LoiBiCatNgang extends Error {}

async function goiMotLan(prompt, { maxOutputTokens, timKiem, temperature }) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens,
      temperature: temperature ?? 0.9,
    },
  };
  if (timKiem) body.tools = [{ google_search: {} }];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_VAN_BAN}:generateContent?key=${apiKey}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Gemini lỗi HTTP ${res.status}: ${JSON.stringify(data).slice(0, 400)}`);
  }

  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text).filter(Boolean).join("");
  const lyDoDung = cand?.finishReason;

  // ĐÂY là lớp chặn quan trọng nhất của cả hệ thống.
  if (lyDoDung && lyDoDung !== "STOP") {
    throw new LoiBiCatNgang(
      `Gemini dừng vì "${lyDoDung}" (không phải STOP). Đã nhận ${text.length} ký tự — coi như hỏng, không dùng.`
    );
  }
  if (!text) {
    throw new Error("Gemini không trả về văn bản. " + JSON.stringify(data).slice(0, 400));
  }

  const nguon = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c?.web?.uri)
    .filter(Boolean);
  return { text, nguon };
}

// Trích JSON, và PHÁT HIỆN được trường hợp bị cắt dở — khác hẳn bản cũ.
export function tachJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const ungVien = fenced ? fenced[1] : text;
  const batDau = ungVien.search(/[[{]/);
  if (batDau === -1) throw new Error("Không tìm thấy JSON trong phản hồi: " + text.slice(0, 200));

  const phanConLai = ungVien.slice(batDau);
  // Quét cân bằng ngoặc, bỏ qua ngoặc nằm trong chuỗi.
  let sau = 0, trongChuoi = false, thoat = false, ketThuc = -1;
  for (let i = 0; i < phanConLai.length; i++) {
    const c = phanConLai[i];
    if (thoat) { thoat = false; continue; }
    if (c === "\\") { thoat = true; continue; }
    if (c === '"') { trongChuoi = !trongChuoi; continue; }
    if (trongChuoi) continue;
    if (c === "{" || c === "[") sau++;
    else if (c === "}" || c === "]") {
      sau--;
      if (sau === 0) { ketThuc = i; break; }
    }
  }
  if (ketThuc === -1) {
    throw new Error(
      `JSON chưa đóng — gần như chắc chắn bị cắt ngang (còn thiếu ${sau} dấu đóng).`
    );
  }
  return JSON.parse(phanConLai.slice(0, ketThuc + 1));
}

function kiemTruong(obj, truongBatBuoc) {
  const thieu = [];
  for (const t of truongBatBuoc) {
    const v = obj?.[t];
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) {
      thieu.push(t);
    }
  }
  if (thieu.length) throw new Error(`JSON thiếu trường bắt buộc: ${thieu.join(", ")}`);
}

/**
 * Lệnh gọi Gemini duy nhất mà cả hệ thống dùng.
 *
 * @param {string} prompt
 * @param {object} opts
 *   nhan          — tên việc, để log và cảnh báo cho dễ đọc
 *   maxOutputTokens — lấy từ NGAN_SACH_TOKEN trong cau-hinh.mjs
 *   json          — true nếu mong đợi JSON trả về
 *   truongBatBuoc — mảng tên trường phải có (chỉ dùng khi json = true)
 *   timKiem       — bật Google Search grounding
 *   batBuoc       — true: thất bại thì ném lỗi. false: trả null và ghi cảnh báo.
 */
export async function hoiGemini(prompt, {
  nhan = "Gemini",
  maxOutputTokens = 1500,
  json = false,
  truongBatBuoc = [],
  timKiem = false,
  temperature,
  batBuoc = false,
} = {}) {
  let loiCuoi;
  // Đúng 2 lần: lần đầu + thử lại 1 lần. Không hơn.
  for (let lan = 1; lan <= 2; lan++) {
    try {
      // Lần thử lại nới thêm 30% token — lý do hỏng hay gặp nhất là chạm trần.
      const tran = lan === 1 ? maxOutputTokens : Math.round(maxOutputTokens * 1.3);
      const { text, nguon } = await goiMotLan(prompt, { maxOutputTokens: tran, timKiem, temperature });
      if (!json) return { text, nguon };
      const duLieu = tachJson(text);
      if (truongBatBuoc.length) kiemTruong(duLieu, truongBatBuoc);
      return { duLieu, text, nguon };
    } catch (err) {
      loiCuoi = err;
      if (lan === 1) {
        console.warn(`   (${nhan}: lần 1 hỏng — ${err.message}. Thử lại lần cuối.)`);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
  ghiCanhBao({
    muc: batBuoc ? "nang" : "vua",
    nguon: nhan,
    viec: "Gemini hỏng sau khi đã thử lại",
    chiTiet: loiCuoi?.message,
  });
  if (batBuoc) throw loiCuoi;
  return null;
}

// ==================== TẠO ẢNH ====================
export async function taoAnh(prompt) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL_ANH, input: prompt }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini tạo ảnh lỗi HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  const khoi = (data?.steps || []).flatMap((s) => s?.content || []);
  const anh = khoi.find((c) => c?.type === "image");
  const b64 = anh?.data || anh?.bytesBase64Encoded;
  if (!b64) throw new Error("Không tìm thấy dữ liệu ảnh trong phản hồi Gemini.");
  return Buffer.from(b64, "base64");
}

// Hỏi Gemini xem một tấm ảnh có đúng nội dung bài không — cửa lọc thứ 4 cho ảnh báo.
export async function kiemAnhBaoCoDung(imageBuffer, tieuDeBai, mimeType = "image/jpeg") {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const prompt = `Đây là ảnh lấy từ một bài báo. Bài báo nói về: "${tieuDeBai}".
Trả lời ĐÚNG một object JSON, không giải thích:
{"laLogo": true/false, "dungNoiDung": true/false, "lyDo": "một câu ngắn"}
- laLogo = true nếu ảnh chỉ là logo toà soạn, ảnh mặc định, ảnh nền trơn, hoặc ảnh chia sẻ chung chung.
- dungNoiDung = true nếu ảnh thật sự minh hoạ được nội dung nêu trên.`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_VAN_BAN}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: imageBuffer.toString("base64") } },
          ] }],
          generationConfig: { maxOutputTokens: 300, temperature: 0 },
        }),
      }
    );
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text).join("");
    const kq = tachJson(text);
    return { laLogo: !!kq.laLogo, dungNoiDung: !!kq.dungNoiDung, lyDo: kq.lyDo || "" };
  } catch (err) {
    // Không kiểm được thì coi như KHÔNG ĐẠT — thà tự tạo ảnh còn hơn đăng ảnh nghi ngờ.
    return { laLogo: true, dungNoiDung: false, lyDo: `không kiểm được: ${err.message}` };
  }
}

// ==================== GIỌNG ĐỌC ====================
export async function taoGiongDoc(text, { voiceName = GIONG_DOC } = {}) {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_TTS}:generateContent`,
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
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini TTS lỗi HTTP ${res.status}`);
  const b64 = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!b64) throw new Error("Gemini TTS không trả về audio.");
  return pcmSangWav(Buffer.from(b64, "base64"), { sampleRate: 24000, numChannels: 1, bitsPerSample: 16 });
}

// Gemini TTS trả PCM thô không có header WAV — phải tự bọc trước khi ffmpeg dùng được.
function pcmSangWav(pcm, { sampleRate, numChannels, bitsPerSample }) {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(numChannels, 22); h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(byteRate, 28); h.writeUInt16LE(blockAlign, 32);
  h.writeUInt16LE(bitsPerSample, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
