// ============================================================================
// AGENT NGHE — chạy hàng ngày 05:00
//
// Việc duy nhất: nạp nguyên liệu. KHÔNG quyết định gì, KHÔNG tạo dòng trong
// bảng Kế hoạch tuần.
//
// Khác bản 16/8: bản đó cho research tự tạo dòng "Chờ duyệt" ngoài lịch khi gặp
// từ khoá nóng. Làm vậy research thành NGƯỜI GHI THỨ HAI vào bảng Kế hoạch —
// phá nguyên tắc "mỗi cột một agent được ghi". Giờ Nghe chỉ gắn cờ, Kế hoạch mới
// là người duy nhất tạo dòng. Vả lại nội dung giờ viết trước 1 ngày nên độ trễ
// còn 1 ngày — cơ chế chèn bài nóng không còn cần thiết.
// ============================================================================
import { DS, CL, NGAN_SACH_TOKEN, LOAI_CO_HAN, HAN_DUNG_NGAY, nowVietnam, isoDateVietnam, congNgay } from "./lib/cau-hinh.mjs";
import { docTatCa, taoTrang, propTitle, propText, propSelect, propNumber, propUrl, propDate, layTitle, laySelect } from "./lib/notion.mjs";
import { hoiGemini } from "./lib/gemini.mjs";
import { layBinhLuanGanDay } from "./lib/facebook.mjs";
import { guiTin } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

async function main() {
  const homNay = nowVietnam();

  console.log("1. Đọc chủ đề đã có (phân trang đầy đủ)...");
  const daCo = await docTatCa(DS.khoChuDe);
  const tenDaCo = daCo.map((r) => layTitle(r.properties[CL.chuDe])).filter(Boolean);
  const chuaPhanLoai = daCo.filter((r) => !laySelect(r.properties[CL.loaiChatLieu])).length;
  console.log(`   -> ${tenDaCo.length} chủ đề, ${chuaPhanLoai} dòng chưa phân loại`);
  if (chuaPhanLoai >= 5) {
    ghiCanhBao({
      muc: "nhe", nguon: "Nghe", viec: "Có chất liệu chưa phân loại",
      chiTiet: `${chuaPhanLoai} dòng để trống "Loại chất liệu" nên Kế hoạch không dùng tới. Vào Notion gán loại cho chúng.`,
    });
  }

  console.log("2. Google Trends Việt Nam...");
  const trend = await layTrends();
  console.log(`   -> ${trend.length} từ khoá`);
  if (trend.length === 0) {
    ghiCanhBao({ muc: "vua", nguon: "Nghe", viec: "Google Trends không trả về gì", chiTiet: "Endpoint RSS không chính thức, Google có thể đã đổi. Nội dung hôm nay sẽ không bám trend." });
  }

  console.log("3. Tìm chất liệu thời sự mới...");
  const tinTuc = await timTinMoi(tenDaCo, trend);
  console.log(`   -> ${tinTuc.length} chất liệu từ tin tức`);

  console.log("4. Đọc bình luận Page...");
  let tuBinhLuan = [];
  try {
    const bl = await layBinhLuanGanDay({ soBai: 10, soBinhLuanMoiBai: 20 });
    console.log(`   -> ${bl.length} bình luận`);
    if (bl.length > 0) tuBinhLuan = await tomTatBinhLuan(bl);
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Nghe", viec: "Không đọc được bình luận Facebook", chiTiet: err.message });
  }

  const tatCa = [...tinTuc, ...tuBinhLuan];
  if (tatCa.length === 0) {
    console.log("Không có chất liệu mới hôm nay.");
    return;
  }

  console.log(`5. Ghi ${tatCa.length} chất liệu mới...`);
  for (const f of tatCa) {
    const props = {
      [CL.chuDe]: propTitle(f.title),
      [CL.ngoNhan]: propText(f.misconception),
      [CL.suThat]: propText(f.truth),
      [CL.gocNhinMoi]: propText(f.newAngle),
      [CL.soLanDaDung]: propNumber(0),
      [CL.trangThai]: propSelect("Nháp"),
      [CL.nguonChatLieu]: propSelect(f.nguon),
    };
    if (f.loai) props[CL.loaiChatLieu] = propSelect(f.loai);
    if (f.sourceUrl) props[CL.nguonThamKhao] = propUrl(f.sourceUrl);
    // Chất liệu thời sự có hạn dùng 90 ngày. Case study và quan điểm cá nhân
    // của Âu Dương thì vô hạn (không đi qua agent này).
    if (LOAI_CO_HAN.includes(f.loai)) {
      props[CL.hanDung] = propDate(isoDateVietnam(congNgay(homNay, HAN_DUNG_NGAY)));
    }
    if (f.mucTieu) props[CL.mucTieuPhuHop] = propSelect(f.mucTieu);
    await taoTrang({ dataSourceId: DS.khoChuDe, properties: props });
    console.log(`   -> ${f.title}`);
  }

  await guiTin(`🔎 <b>Nghe</b> — thêm ${tatCa.length} chất liệu mới${trend.length ? ` (bám ${trend.length} từ khoá xu hướng)` : ""}`);
}

async function layTrends() {
  const urls = [
    "https://trends.google.com/trending/rss?geo=VN",
    "https://trends.google.com/trends/trendingsearches/daily/rss?geo=VN",
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; TiaraEduBot/1.0)" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const xml = await res.text();
      const ds = [...xml.matchAll(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/g)]
        .map((m) => m[1].trim())
        .filter((t) => t && !/search trends|daily search|trending now/i.test(t));
      if (ds.length) return ds.slice(0, 20);
    } catch { /* thử url tiếp theo */ }
  }
  return [];
}

async function timTinMoi(tenDaCo, trend) {
  const phanTrend = trend.length
    ? `\nTừ khoá đang được tìm nhiều nhất tại Việt Nam HÔM NAY (xếp theo độ hot giảm dần):\n${trend.map((t) => `- ${t}`).join("\n")}\n\nƯU TIÊN chủ đề trùng hoặc liên quan tới các từ khoá này. Nếu không từ khoá nào liên quan tới hai chủ đề bên dưới thì vẫn tìm bình thường — KHÔNG gượng ép liên hệ.\n`
    : "";

  const prompt = `Bạn là trợ lý nghiên cứu cho Tiara Edu — định hướng nghề nghiệp cho học sinh 15-18 tuổi tại Việt Nam. Dùng công cụ tìm kiếm tìm tin tức, số liệu THẬT và MỚI (trong 14 ngày gần đây) thuộc 1 trong 2 chủ đề:
1. Kỳ thi THPT / thay đổi quy chế tuyển sinh đại học tại Việt Nam.
2. Thị trường lao động thanh niên / thất nghiệp sau tốt nghiệp / khoảng cách đào tạo với nhu cầu doanh nghiệp.
${phanTrend}
Các chủ đề ĐÃ CÓ (không lặp lại chủ đề gần giống):
${tenDaCo.slice(-120).map((t) => `- ${t}`).join("\n")}

Chỉ lấy thông tin có nguồn thật, có URL bài báo cụ thể (KHÔNG phải URL trang chủ). KHÔNG bịa số liệu. Không tìm được gì thật sự mới thì trả về mảng rỗng.

QUAN TRỌNG — trường "truth" PHẢI mở đầu bằng đúng tên đơn vị công bố số liệu (suy ra từ sourceUrl: tên báo như "báo Tuổi Trẻ", "báo Lao Động", "VnExpress"; hoặc tên cơ quan như "Bộ GD-ĐT", "Bộ Nội vụ", "Chính phủ"...), rồi mới nêu số liệu. Ví dụ đúng: "Theo báo Tuổi Trẻ, mức điểm chuẩn... chênh lệch đến 15 điểm." Ví dụ SAI (cấm dùng): "Theo dữ liệu thị trường lao động...", "Theo thống kê..." — những cụm chung chung không nêu tên nguồn cụ thể sẽ bị agent viết bài chặn lại sau này, gây thiếu bài trên Page.

Riêng phần nào lấy từ danh sách "từ khoá đang được tìm nhiều nhất" ở trên (ví dụ: mức độ hot, thứ hạng tìm kiếm, việc một chủ đề đang được quan tâm nhiều) — không phải số liệu từ bài báo — thì PHẢI ghi rõ "Theo số liệu xu hướng tìm kiếm Google Trends" làm nguồn cho phần đó, không được gộp chung vào tên báo.

Trả về ĐÚNG một object JSON:
{"ketQua":[{"title":"...","misconception":"...","truth":"Theo <tên nguồn cụ thể>, số liệu cụ thể...","newAngle":"...","sourceUrl":"https://..."}]}
Tối đa 3 phần tử.`;

  const kq = await hoiGemini(prompt, {
    nhan: "Tìm chất liệu mới", maxOutputTokens: NGAN_SACH_TOKEN.timChatLieu,
    json: true, truongBatBuoc: ["ketQua"], timKiem: true,
  });
  if (!kq) return [];
  const ds = Array.isArray(kq.duLieu.ketQua) ? kq.duLieu.ketQua : [];
  return ds
    .filter((f) => f?.title && f?.truth && f?.sourceUrl)
    .map((f) => ({
      title: f.title, misconception: f.misconception || "", truth: f.truth,
      newAngle: f.newAngle || "", sourceUrl: f.sourceUrl,
      loai: "Thực trạng xã hội", nguon: "Research agent",
      mucTieu: "Thực trạng & phân tích",
    }));
}

async function tomTatBinhLuan(bl) {
  const mau = bl.slice(0, 150).join("\n---\n");
  const prompt = `Đây là bình luận thật trên trang Facebook Tiara Edu. Đọc và rút ra tối đa 3 mối quan tâm/băn khoăn LẶP LẠI NHIỀU NHẤT. Giữ ẩn danh hoàn toàn: không trích tên, không trích chi tiết nhận dạng, chỉ nêu chủ đề chung.

${mau}

Trả về ĐÚNG một object JSON:
{"ketQua":[{"title":"...","misconception":"...","truth":"góc nhìn Tiara Edu muốn làm rõ","newAngle":"..."}]}
Không có gì đáng chú ý thì trả về {"ketQua":[]}.`;

  const kq = await hoiGemini(prompt, {
    nhan: "Tóm tắt bình luận", maxOutputTokens: NGAN_SACH_TOKEN.timChatLieu,
    json: true, truongBatBuoc: ["ketQua"],
  });
  if (!kq) return [];
  return (kq.duLieu.ketQua || [])
    .filter((f) => f?.title && f?.truth)
    .map((f) => ({
      title: f.title, misconception: f.misconception || "", truth: f.truth,
      newAngle: f.newAngle || "", sourceUrl: "",
      loai: "", // để trống — Âu Dương tự phân loại, và Nghe sẽ nhắc nếu tồn nhiều
      nguon: "CSKH - bình luận Page",
    }));
}

chay("Nghe", main);
