// ============================================================================
// AGENT NỘI DUNG — chạy 09:00 T2–T6 (viết cho hôm sau) · 15:00 T7 (viết cho CN + T2)
//
// Việc duy nhất: biến tiêu đề đã duyệt thành câu chữ cụ thể.
//
// CHẠY LẠI ĐƯỢC TỪNG DÒNG. Nó chỉ xử lý các dòng đang nằm ở bảng "Chờ viết".
// Viết xong dòng nào là chuyển dòng đó sang bảng "Nội dung" ngay, không gom cuối.
// Chạy lại lần hai là tự động tiếp tục chỗ dở.
//
// LỖI A-7 ĐÃ SỬA: bản cũ viết xong TOÀN BỘ 35 bài rồi mới ghi Notion, và lệnh
// gọi Gemini nằm NGOÀI khối try. Hỏng ở bài thứ 30 là mất trắng 29 bài trước đó
// cùng toàn bộ tiền API.
// ============================================================================
import {
  DS, C, TT, TUYEN, MUC_TIEU_TUAN, NGAN_SACH_TOKEN, VOICEOVER_CLIP_MOI_TUAN, DRY_RUN,
  nowVietnam, isoDateVietnam, congNgay, optionalEnv,
  MO_TA_KHUNG, RANH_GIOI_NOI_DUNG_NGUOC,
} from "./lib/cau-hinh.mjs";
import {
  docTatCa, capNhatTrang, chuyenTrang, propText, propSelect, propNumber,
  layTitle, layText, laySelect, layDate,
} from "./lib/notion.mjs";
import { hoiGemini } from "./lib/gemini.mjs";
import { vanPhongChoBai } from "./lib/van-phong.mjs";
import { dungTheChu } from "./lib/media.mjs";
import { guiLoDuyet, guiTin } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

async function main() {
  const homNay = nowVietnam();
  const ngayCanViet = xacDinhNgay(homNay);
  console.log(`Viết nội dung cho: ${ngayCanViet.join(", ")}`);

  const ch = await docCauHinhTuan();
  console.log(`Mục tiêu tuần: ${ch.mucTieuTuan || "(chưa đặt)"}`);
  if (ch.ghiChu) console.log(`Ghi chú định hướng: ${ch.ghiChu}`);
  if (ch.tongGiong) console.log(`Tông giọng tuần này: ${ch.tongGiong}`);
  if (ch.doDai) console.log(`Độ dài caption: ${ch.doDai}`);

  const daGom = await donChuDeDaDuyet();

  console.log("1. Lấy các dòng đã duyệt chủ đề, đang chờ viết...");
  // 27/8: bảng đã gộp làm 1 — phải lọc rõ Trạng thái = "Chờ viết", nếu không sẽ
  // vớt luôn cả những dòng cùng ngày nhưng đang ở trạng thái khác (đã đăng, bị bỏ...).
  let rows = await docTatCa(DS.choViet, {
    filter: {
      and: [
        { property: C.ngayDang, date: { on_or_before: ngayCanViet[ngayCanViet.length - 1] } },
        { property: C.trangThai, select: { equals: TT.choViet } },
      ],
    },
  });

  // Chạy khô chặn mọi lệnh ghi Notion — kể cả lệnh chuyển bảng ở bước 0. Nghĩa là
  // bảng 2 vẫn rỗng, và nếu chỉ đọc bảng 2 thì lần chạy khô nào cũng ra 0 bài rồi
  // dừng, không thử được gì. Ghép thẳng các dòng vừa "duyệt" vào để chạy khô đi
  // hết được cả luồng viết.
  if (DRY_RUN && daGom.length) {
    const daCo = new Set(rows.map((r) => r.id));
    const them = daGom.filter(
      (r) => !daCo.has(r.id) && ngayCanViet.includes(layDate(r.properties[C.ngayDang]))
    );
    if (them.length) {
      console.log(`   [DRY_RUN] ghép thêm ${them.length} dòng vừa duyệt vì lệnh chuyển bảng không thật sự chạy`);
      rows = rows.concat(them);
    }
  }

  const baiCanViet = rows.map(docDong).filter((b) => b.tieuDe);
  console.log(`   -> ${baiCanViet.length} bài cần viết`);
  if (baiCanViet.length === 0) {
    // Nói rõ VÌ SAO rỗng. Câu "có thể chủ đề chưa được duyệt" cũ khiến người ta
    // phải tự đi dò xem mình sai ở đâu.
    const ngayDaDuyet = [...new Set(daGom.map((r) => layDate(r.properties[C.ngayDang])).filter(Boolean))].sort();
    let lyDo;
    if (daGom.length === 0) {
      lyDo = `Chưa có dòng nào ở bảng Kế hoạch được đổi Trạng thái sang "Đã duyệt chủ đề".`;
    } else if (ngayDaDuyet.some((d) => ngayCanViet.includes(d))) {
      lyDo = `Đã chuyển ${daGom.length} chủ đề sang bảng Chờ viết nhưng đọc lại chưa thấy.` +
        ` Notion đôi khi trễ vài giây — chạy lại lần nữa là được.`;
    } else if (ngayDaDuyet.length === 0) {
      lyDo = `Có ${daGom.length} chủ đề đã duyệt nhưng chúng đang TRỐNG cột "Ngày đăng" — điền ngày rồi chạy lại.`;
    } else {
      lyDo = `Có ${daGom.length} chủ đề đã duyệt, nhưng chúng nằm ở ngày khác: ${ngayDaDuyet.join(", ")}.` +
        ` Duyệt thêm chủ đề của ${ngayCanViet.join(", ")}, hoặc chạy lại với ô "ngày" = ${ngayDaDuyet[0]}.`;
    }
    console.log(`   ${lyDo}`);
    await guiTin(`ℹ️ Không có bài nào chờ viết cho ${ngayCanViet.join(", ")}.\n${lyDo}`);
    return;
  }

  // Chọn slot có giọng đọc thật — rải đều, không dồn liền nhau.
  const clipIdx = baiCanViet.map((b, i) => (b.dinhDang === "Clip" ? i : -1)).filter((i) => i !== -1);
  const soGiong = Math.min(Math.ceil((VOICEOVER_CLIP_MOI_TUAN * ngayCanViet.length) / 7), clipIdx.length);
  const coGiong = new Set();
  for (let k = 0; k < soGiong; k++) coGiong.add(clipIdx[Math.round((k * clipIdx.length) / Math.max(1, soGiong))]);

  console.log("2. Viết từng bài — chuỗi lệnh nhỏ, ghi ngay sau mỗi bài...");
  const daXong = [];
  for (let i = 0; i < baiCanViet.length; i++) {
    const bai = baiCanViet[i];
    bai.coGiongDoc = coGiong.has(i);
    console.log(`   [${i + 1}/${baiCanViet.length}] ${bai.dinhDang} · ${bai.ngayDang} ${bai.gioDang} · ${bai.tieuDe.slice(0, 40)}`);
    try {
      const ok = await vietMotBai(bai, ch);
      if (ok) daXong.push(bai);
    } catch (err) {
      ghiCanhBao({ muc: "vua", nguon: "Nội dung", viec: "Bài viết hỏng", chiTiet: `${bai.ngayDang} ${bai.gioDang}: ${err.message}` });
      await danhDauLoi(bai, err.message);
    }
  }

  console.log("3. Kiểm ranh giới cứng theo lô 5 bài...");
  for (let i = 0; i < daXong.length; i += 5) {
    await kiemRanhGioi(daXong.slice(i, i + 5));
  }

  console.log("4. Đổi trạng thái sang Chờ duyệt nội dung + gửi lô duyệt...");
  const guiDi = [];
  for (const bai of daXong) {
    if (bai.viPham) {
      // Vi phạm ranh giới cứng thì KHÔNG bao giờ trộn vào danh sách chờ duyệt
      // bình thường — dòng lỗi phải nằm riêng để không bị duyệt nhầm.
      await danhDauLoi(bai, `Vi phạm ranh giới cứng: ${bai.viPham}`);
      continue;
    }
    // 27/8: bảng đã gộp làm 1 — không còn chuyenTrang, chỉ đổi Trạng thái.
    await capNhatTrang(bai.pageId, {
      [C.caption]: propText(bai.caption),
      ...(bai.theChu ? { [C.theChu]: propText(bai.theChu) } : {}),
      [C.trangThai]: propSelect(TT.choDuyetNoiDung),
    });
    guiDi.push(bai);
  }

  await guiLoDuyet(guiDi, `Nội dung ${ngayCanViet.join(" + ")}`);
  console.log(`Hoàn tất. ${guiDi.length}/${baiCanViet.length} bài đã gửi chờ duyệt.`);
}

// BƯỚC 0 — tự chuyển chủ đề đã duyệt sang trạng thái "Chờ viết".
//
// Trước 27/8, đây là bước "chuyển bảng" (Kế hoạch → Chờ viết). Từ khi gộp về 1
// bảng duy nhất, chỉ còn là đổi cột Trạng thái — không di chuyển dữ liệu đi đâu
// nữa. Âu Dương vẫn chỉ cần đổi Trạng thái sang "Đã duyệt chủ đề" trên Notion
// (bôi đen nhiều dòng rồi đổi một lần), phần đổi tiếp sang "Chờ viết" để máy lo.
//
// Hỏng ở đây KHÔNG được làm chết cả lượt viết — chỉ cảnh báo rồi đi tiếp.
async function donChuDeDaDuyet() {
  console.log("0. Đổi trạng thái các chủ đề đã duyệt sang Chờ viết...");
  try {
    const rows = await docTatCa(DS.keHoachTuan, {
      filter: { property: C.trangThai, select: { equals: TT.daDuyetChuDe } },
    });
    if (rows.length === 0) {
      console.log("   -> không có dòng nào mới được duyệt");
      return [];
    }
    let ok = 0;
    for (const r of rows) {
      try {
        await capNhatTrang(r.id, { [C.trangThai]: propSelect(TT.choViet) });
        ok++;
      } catch (err) {
        ghiCanhBao({
          muc: "vua", nguon: "Nội dung", viec: "Không chuyển được chủ đề sang bảng Chờ viết",
          chiTiet: `${layTitle(r.properties[C.tieuDe]).slice(0, 60)}: ${err.message}`,
        });
      }
    }
    console.log(`   -> đã chuyển ${ok}/${rows.length} chủ đề`);
    return rows;
  } catch (err) {
    ghiCanhBao({ muc: "vua", nguon: "Nội dung", viec: "Không đọc được bảng Kế hoạch tuần", chiTiet: err.message });
    return [];
  }
}

// T7 viết cho CN + T2 (vì Chủ nhật Âu Dương không duyệt được). T2–T6 viết cho hôm sau.
function xacDinhNgay(homNay) {
  const ghiDe = optionalEnv("CONTENT_DATES", "");
  if (ghiDe) return ghiDe.split(",").map((s) => s.trim()).filter(Boolean);
  const thu = homNay.getUTCDay(); // 6 = thứ 7
  if (thu === 6) return [isoDateVietnam(congNgay(homNay, 1)), isoDateVietnam(congNgay(homNay, 2))];
  return [isoDateVietnam(congNgay(homNay, 1))];
}

// Mục tiêu tuần phải tới được cả khâu VIẾT, không chỉ khâu lên kế hoạch. Nó quyết
// CTA cuối bài: tuần "Tăng click vào link" thì mọi bài phải đẩy về link test, tuần
// "Tăng tương tác" thì kết bằng câu hỏi mở.
// 21/8: ba ô "Ghi chú định hướng tuần", "Tông giọng", "Độ dài caption" trước nay
// KHÔNG AI ĐỌC ở khâu viết. Âu Dương điền "500-700 chữ, chi tiết hơn" vào Notion
// thì bài vẫn ra 300-500 chữ như cũ — cùng bệnh với ô mục tiêu tuần.
// Nay nối cả bốn ô vào khâu viết.
async function docCauHinhTuan() {
  const rong = { mucTieuTuan: "", ghiChu: "", tongGiong: "", doDai: "" };
  try {
    const p = (await docTatCa(DS.cauHinhTuan, { page_size: 1 }))[0]?.properties;
    if (!p) return rong;
    const mt = laySelect(p["Mục tiêu tuần"]) || "";
    return {
      mucTieuTuan: mt in MUC_TIEU_TUAN ? mt : "",
      ghiChu: layText(p["Ghi chú định hướng tuần"]) || "",
      tongGiong: layText(p["Tông giọng / phong cách nhấn mạnh"]) || "",
      doDai: layText(p["Độ dài caption mong muốn"]) || "",
    };
  } catch { return rong; }
}

// KHÔNG viết lại CTA ở đây. Hook và CTA đã có sẵn trong writing-style.md, chia
// riêng cho từng tuyến, và van-phong.mjs nạp đúng khối của bài vào prompt rồi.
// Thêm một bảng CTA ở file này là tạo hai nguồn sự thật đá nhau — đúng bệnh mà
// bản 18/8 đã chữa khi cắt file văn phong thành khối.
//
// Bảng dưới đây CHỈ là CTA TƯƠNG TÁC (tag, chia sẻ, bình luận) — thứ duy nhất
// mục tiêu tuần được phép đổi. CTA chuyển đổi thì cố định, xem CHUYEN_DOI bên dưới.
const TUONG_TAC_THEO_MUC_TIEU = {
  "Tăng tiếp cận":
    "mời tag hoặc gửi bài cho một người cụ thể mà người đọc thấy giống — nói rõ giống ở điểm nào, đừng nói chung chung kiểu \"tag bạn bè vào đây\".",
  "Tăng tương tác":
    "kết bằng MỘT câu hỏi mở cụ thể, dễ trả lời bằng một dòng bình luận. Không hỏi kiểu \"bạn nghĩ sao\".",
  "Tăng làm test":
    "bỏ phần mời tương tác, dồn sức vào lời mời làm bài test cho gọn và rõ.",
  "Bán hàng":
    "bỏ phần mời tương tác, dồn sức vào lời mời tìm hiểu chương trình.",
};

// HAI ĐÍCH CHUYỂN ĐỔI, KHÔNG CÓ CÁI THỨ BA. Cả hai đều nằm trên landing page,
// nơi đã dựng sẵn tự động hoá. Mỗi hành động chuyển đổi mới đẻ ra là một nhánh
// phải vận hành bằng tay.
const CHUYEN_DOI = `CHỈ CÓ HAI HÀNH ĐỘNG CHUYỂN ĐỔI ĐƯỢC PHÉP MỜI, cả hai đều ở landing page qua link bình luận đầu tiên:
  (1) làm bài test định hướng, hoặc (2) mua bộ báo cáo.
Bài này mời cái nào là do phần văn phong của tuyến quy định — theo đúng đó, không tự đổi.
TUYỆT ĐỐI KHÔNG mời hành động chuyển đổi nào khác: không mời nhắn tin cho Page, không mời inbox, không mời comment ngày sinh hay con số của mình, không mời điền form nào khác, không mời để lại số điện thoại/email. Toàn bộ tự động hoá nằm ở landing page.`;
function docDong(r) {
  const p = r.properties;
  return {
    pageId: r.id,
    tieuDe: layTitle(p[C.tieuDe]),
    ngayDang: layDate(p[C.ngayDang]),
    gioDang: laySelect(p[C.gioDang]),
    dinhDang: laySelect(p[C.dinhDang]),
    tuyen: laySelect(p[C.tuyen]),
    gocNhin: laySelect(p[C.gocNhin]),
    chatLieuNguon: layText(p[C.chatLieuNguon]),
    canCu: layText(p[C.canCu]),
  };
}

// 22/8 — theo yêu cầu Âu Dương: lỗi do MÁY tự phát hiện (crash khi viết, hoặc
// vi phạm ranh giới cứng) không còn nằm lì ở trạng thái "Lỗi – cần xem" chờ
// sửa tay nữa. Coi đây là tín hiệu "chất liệu/góc nhìn này có vấn đề", tự động
// đưa chủ đề về Kho tiêu đề để dành để dùng lại sau bằng góc nhìn khác — đúng
// hệt cách nút "🗑 Bỏ" trên Telegram đang làm với bài đã duyệt.
// Vẫn báo Telegram để Âu Dương biết, không im lặng.
async function danhDauLoi(bai, lyDo) {
  await capNhatTrang(bai.pageId, { [C.goiYSua]: propText(lyDo) });
  await chuyenTrang(bai.pageId, DS.khoTieuDe);
  await capNhatTrang(bai.pageId, { "Số lần bị bỏ": propNumber(1) });
  await guiTin(
    `⚠️ <b>Máy tự phát hiện lỗi, đã cất chủ đề</b> — ${bai.tieuDe}\n` +
    `Lý do: ${lyDo}\n` +
    `Đã chuyển về Kho tiêu đề để dành, có thể dùng lại sau bằng góc nhìn khác. Không cần chị làm gì thêm — nhưng nếu cùng một chất liệu bị lỗi lặp lại nhiều lần, nên sửa gốc ở bảng "0 · Kho chủ đề".`
  );
}

// ==================== VIẾT MỘT BÀI ====================
async function vietMotBai(bai, ch = {}) {
  const soMucTieu = TUYEN.find((t) => t.ten === bai.tuyen)?.id;
  if (!soMucTieu) throw new Error(`Không nhận ra tuyến nội dung "${bai.tuyen}"`);
  const vanPhong = await vanPhongChoBai({ mucTieu: soMucTieu, gocNhin: bai.gocNhin });
  const laClip = bai.dinhDang === "Clip";

  // --- Bước A: caption ---
  const capt = await hoiGemini(promptCaption(bai, vanPhong, laClip, ch), {
    nhan: `Caption ${bai.gioDang}`,
    maxOutputTokens: laClip ? NGAN_SACH_TOKEN.captionClip : NGAN_SACH_TOKEN.captionBaiViet,
    json: true,
    truongBatBuoc: ["caption"],
  });
  if (!capt) throw new Error("Không viết được caption sau khi đã thử lại");
  bai.caption = String(capt.duLieu.caption).trim();
  if (bai.caption.length < 80) throw new Error(`Caption chỉ ${bai.caption.length} ký tự — quá ngắn, coi như hỏng`);

  if (!laClip) return true;

  // --- Bước B: thẻ chữ, rút TỪ caption vừa viết (không viết song song) ---
  const the = await hoiGemini(promptTheChu(bai), {
    nhan: `Thẻ chữ ${bai.gioDang}`,
    maxOutputTokens: NGAN_SACH_TOKEN.theChu,
    json: true,
    truongBatBuoc: ["cardTitle", "cardItems"],
  });
  if (!the) throw new Error("Không rút được thẻ chữ sau khi đã thử lại");
  const t = the.duLieu;

  // --- Bước C: lời đọc, rút TỪ thẻ chữ vừa có ---
  let kichBan = "";
  if (bai.coGiongDoc) {
    const ld = await hoiGemini(promptLoiDoc(t), {
      nhan: `Lời đọc ${bai.gioDang}`,
      maxOutputTokens: NGAN_SACH_TOKEN.loiDoc,
      json: true,
      truongBatBuoc: ["loiDoc"],
    });
    kichBan = ld ? String(ld.duLieu.loiDoc).trim() : "";
    if (!kichBan) bai.coGiongDoc = false;
  }

  bai.theChu = dungTheChu({
    cardTitle: t.cardTitle,
    cardItems: Array.isArray(t.cardItems) ? t.cardItems : [],
    cardNote: t.cardNote || "",
    nhanManh: !!t.nhanManh,
    coGiongDoc: bai.coGiongDoc,
    kichBanGiongDoc: kichBan,
  });
  return true;
}

// [khung:XXX] được ke-hoach.mjs nhét vào cột "Căn cứ" (xem dungCanCu) — đọc lại ở
// đây để ép đúng cấu trúc khi viết, thay vì để model tự quyết cấu trúc bài dài.
function khungTuCanCu(canCu) {
  return String(canCu || "").match(/\[khung:([^\]]+)\]/)?.[1] || "";
}

function promptCaption(bai, vanPhong, laClip, ch = {}) {
  const khung = khungTuCanCu(bai.canCu);
  const khoiKhung = khung && MO_TA_KHUNG[khung]
    ? `\n=== KHUNG VIẾT BẮT BUỘC CHO BÀI NÀY: ${khung} ===\nViết theo đúng trình tự: ${MO_TA_KHUNG[khung]}.\nKhông trộn khung khác, không tự đổi sang cấu trúc quen thuộc hơn.\n`
    : "";
  // "Nội dung ngược" chỉ áp dụng cho Clip tuyến 1 (chốt 27/8/2026) — xem writing-style.md
  // khối MỤC TIÊU 1. Ranh giới bổ sung này áp dụng chung cho cả hệ thống, nhưng chỉ
  // CẦN nhắc rõ ở đây vì đây là tuyến duy nhất chủ động khai thác "điều không phù hợp".
  const khoiNguoc = laClip && bai.tuyen === "Nhận diện bản thân"
    ? `\n=== NỘI DUNG NGƯỢC — RANH GIỚI BẮT BUỘC (chốt 27/8/2026) ===\n${RANH_GIOI_NOI_DUNG_NGUOC}\n`
    : "";
  return `Bạn viết caption cho một bài đăng Facebook của Tiara Edu. Viết ĐÚNG văn phong dưới đây, không viết theo giọng AI/copywriter thông thường.

=== VĂN PHONG & CẤU TRÚC BẮT BUỘC ===
${vanPhong}
${khoiKhung}${khoiNguoc}

=== BÀI NÀY ===
Tiêu đề đã duyệt: ${bai.tieuDe}
Định dạng: ${laClip ? "Clip ngắn dạng thẻ chữ" : "Bài viết kèm ảnh"}
Chất liệu được dùng — VIẾT LẠI hoàn toàn theo văn phong trên. Đây là tư liệu để hiểu, không phải bản nháp để sửa:
- TUYỆT ĐỐI không chép lại câu chữ gốc, không giữ giọng sách vở/tử vi, không liệt kê khô khan.
- Phần thần số học trong chất liệu là DỮ LIỆU CHUẨN của Tiara Edu, thuộc sản phẩm riêng của công ty. Chỉ được dùng đúng những gì có trong chất liệu dưới đây. KHÔNG tự suy ra ý nghĩa con số/chỉ số nào khác, KHÔNG lấy kiến thức thần số học ngoài, KHÔNG đổi hay làm mềm nội dung cho dễ nghe.
- Không trích dài nguyên khối làm lộ giáo trình. Lấy MỘT ý, viết thành bài của Tiara.
- KHÔNG LỘ CÔNG THỨC TÍNH chỉ số. Không hướng dẫn cộng chữ số ngày sinh, không "rút gọn về một chữ số". Người đọc phải dùng được ngay, không phải làm toán. Muốn biết chính xác chỉ số của mình thì làm bài test — đó là việc của CTA.
- Với chỉ số phải tính (Đường đời, Sứ mệnh, Linh hồn): ĐỐI CHIẾU BẰNG ĐẶC ĐIỂM. Viết theo hướng "nếu bạn thấy mình hay ..., bạn dễ là số ...". Đừng mở bài bằng "hãy tính chỉ số của bạn".
- Với Ngày sinh: viết thẳng theo ngày trong tháng, ai cũng biết mình sinh ngày mấy.
"""
${bai.chatLieuNguon}
"""
${ch.ghiChu ? `
=== ĐỊNH HƯỚNG TUẦN NÀY (Âu Dương ghi, bám sát) ===
${ch.ghiChu}
` : ""}
=== CTA ===
${CHUYEN_DOI}
${ch.mucTieuTuan ? `Mục tiêu tuần này: ${ch.mucTieuTuan} — ${TUONG_TAC_THEO_MUC_TIEU[ch.mucTieuTuan] || ""}` : ""}
${laClip
  ? `Đây là bài kèm CLIP. Nội dung chính nằm ở THẺ CHỮ TRÊN CLIP, không phải ở caption.

  MẶC ĐỊNH: caption NGẮN, 80-150 chữ. Một câu hook, một hai câu nói thêm cái mà thẻ chữ
  không kịp nói, rồi CTA. KHÔNG kể lại toàn bộ nội dung clip bằng chữ — người xem đã xem
  clip rồi, đọc lại lần nữa là thừa. KHÔNG viết một câu chuyện riêng ở caption rồi clip lại
  nói chuyện khác — như vậy là tiêu hai ý tưởng cho một bài.

  CHỈ viết caption dài (250-400 chữ) khi chất liệu có nhiều ý mà 3 thẻ chữ không chứa hết.
  Khi đó BẮT BUỘC mở caption bằng một câu dẫn người xem đọc tiếp, ví dụ "Phần quan trọng
  nhất không nằm trong clip — đọc tiếp ở đây:". Không có câu dẫn đó thì viết ngắn.`
  : `Đây là Bài viết. Caption đầy đủ ${ch.doDai || "300-500 chữ"} — đây là nơi phân tích sâu.`}
${ch.tongGiong ? `Tông giọng nhấn mạnh tuần này: ${ch.tongGiong}. Vẫn giữ nguyên mọi ranh giới ở phần văn phong — đây là nhấn mạnh, KHÔNG phải quyền vượt luật.` : ""}

=== CHỈ ĐƯỢC DÙNG TƯ LIỆU ĐƯỢC CẤP ===
Mọi số liệu, thực trạng, nghiên cứu, tên tổ chức, trích dẫn xuất hiện trong bài PHẢI có sẵn trong phần chất liệu ở trên hoặc trong phần văn phong. TUYỆT ĐỐI không lấy thêm thông tin từ kiến thức nền của bạn, không viện dẫn "theo một nghiên cứu", "thống kê cho thấy", "các chuyên gia nói" khi chất liệu không có. Thiếu số liệu thì viết bài không có số liệu — thà nhạt còn hơn sai nguồn. Tiara Edu là công ty giáo dục, một con số bịa là mất uy tín thật.

QUAN TRỌNG: KHÔNG đặt link vào caption. Link sẽ được đăng ở bình luận đầu tiên (Facebook giảm reach bài có link ngoài trong caption). CTA trong caption chỉ mời hành động bằng lời, không kèm URL.

Trả về ĐÚNG một object JSON, không giải thích, không dùng markdown code fence:
{"caption": "toàn bộ nội dung bài đăng hoàn chỉnh, kể cả CTA và 3-5 hashtag cụ thể ở cuối"}`;
}

function promptTheChu(bai) {
  return `Đây là caption đã viết xong cho một Clip của Tiara Edu:

"""
${bai.caption}
"""

Hãy RÚT ra nội dung thẻ chữ sẽ chạy trên clip, dựa đúng vào caption trên — không thêm ý mới.

Quy cách bắt buộc:
- cardTitle: tiêu đề ngắn, bắt mắt, tiếng Việt có dấu, có thể viết hoa toàn bộ.
- cardItems: 3 ý (chỉ 3, không hơn — clip chỉ hiển thị được 3). Mỗi ý gồm heading dưới 10 chữ và detail một câu dưới 20 chữ.
- Sắp ý gợi tò mò/hấp dẫn nhất lên trước.
- cardNote: một câu đúc kết ngắn, để chuỗi rỗng nếu không cần. NẾU caption trên dài hơn 250 chữ (tức là còn nội dung mà 3 thẻ không chứa hết) thì cardNote phải là câu dẫn người xem xuống caption, ví dụ "Còn một điều nữa — đọc ở phần mô tả".
- nhanManh: true nếu nội dung mang tính thông báo/mốc thời gian quan trọng (sẽ dùng nền đỏ burgundy và nhạc nhóm thời sự), ngược lại false.
- TUYỆT ĐỐI KHÔNG dùng emoji trong cardTitle/cardItems/cardNote — chữ do ffmpeg vẽ bằng font thường, emoji sẽ ra ô vuông trống.

Trả về ĐÚNG một object JSON:
{"cardTitle":"...","cardItems":[{"heading":"...","detail":"..."}],"cardNote":"...","nhanManh":false}`;
}

function promptLoiDoc(the) {
  const y = (the.cardItems || []).slice(0, 3).map((i) => `${i.heading}: ${i.detail}`).join(" · ");
  return `Viết lời đọc cho một clip ngắn của Tiara Edu, giọng cô giáo nói chuyện gần gũi với học sinh.

Nội dung thẻ chữ trên clip:
Tiêu đề: ${the.cardTitle}
Ba ý: ${y}

Yêu cầu: 40-55 chữ (khoảng 14-18 giây khi đọc tốc độ tự nhiên). Kể đúng nội dung ba ý trên, KHÔNG đọc máy móc từng gạch đầu dòng. Không hashtag, không nhắc "bấm vào link".

Trả về ĐÚNG một object JSON:
{"loiDoc": "..."}`;
}

// ==================== KIỂM RANH GIỚI CỨNG ====================
// Gộp 5 bài một lệnh — 7 lệnh/tuần thay vì 35.
//
// Bộ kiểm này giờ là NGƯỜI GÁC CỔNG, không còn là cảnh báo: vì đã chốt "quá
// 06:00 chưa duyệt thì tự duyệt nếu qua bộ kiểm", nó có quyền cho bài lên Page
// mà không ai đọc. Vì vậy chặn phải chặt.
async function kiemRanhGioi(lo) {
  if (lo.length === 0) return;
  const ds = lo.map((b, i) => `--- BÀI ${i + 1} (tuyến: ${b.tuyen}) ---\n${b.caption}`).join("\n\n");
  const prompt = `Bạn là người soát nội dung cuối cùng cho Tiara Edu — công ty định hướng nghề nghiệp cho học sinh 15-18 tuổi. Soát ${lo.length} bài dưới đây theo ĐÚNG các tiêu chí chặn, không thêm tiêu chí nào khác.

CHẶN nếu bài vi phạm bất kỳ điều nào:
1. Lộ tên riêng thật của người thân (chồng/con của tác giả) — chất liệu cá nhân phải được ẩn danh hoá thành "một bạn học sinh", "một gia đình Tiara Edu từng đồng hành".
2. Có SỐ LIỆU cụ thể (con số, phần trăm, thống kê) mà KHÔNG gọi đúng tên nguồn cụ thể — điều này BẮT BUỘC, phải chặn. Nói lướt kiểu "theo thống kê", "nhiều nghiên cứu chỉ ra" mà không có tên nguồn = vi phạm. Các loại thông tin KHÔNG phải số liệu (nhận định, xu hướng chung, kinh nghiệm thực tế, quan điểm) thì KHÔNG bắt buộc nêu nguồn — có nguồn thì tốt, nhưng thiếu nguồn ở nhóm này KHÔNG được tính là vi phạm điều 2.
3. Kết luận bố mẹ sai / cổ hủ / không hiểu gì, hoặc có giọng mỉa mai bố mẹ, hoặc làm con thấy mình là nạn nhân còn bố mẹ là đối thủ.
4. Nội dung gây tranh cãi mạnh, đụng tôn giáo/chính trị, không đúng thuần phong mỹ tục, hoặc không phù hợp hình ảnh người làm giáo dục.
5. Sai bộ xưng hô: bài cho CON phải xưng "cô" gọi "con"; bài cho MẸ phải xưng "mình" gọi "bạn"/"mẹ". (Mục tiêu 1,2,3,4 là cho con. Mục tiêu 5,6 là cho mẹ.)
6. Nhắc thẳng tên thuật ngữ NLP hoặc tên học thuật của nguyên lý tâm lý trong bài.
7. Caption cụt giữa chừng, thiếu đầu thiếu đuôi, hoặc còn lẫn cú pháp JSON.
8. Dùng ngôn ngữ tuyệt đối hoá vô căn cứ về tương lai nghề nghiệp/con người của người đọc — ví dụ "chắc chắn sẽ...", "100% phù hợp...", "không bao giờ sai", "chắc chắn thành công". KHÔNG áp dụng cho các phát biểu chắc chắn về sự kiện/số liệu đã có nguồn — chỉ chặn khi khẳng định tuyệt đối về tương lai hoặc bản chất con người.

KHÔNG chặn vì: độ dài lệch chuẩn, dùng emoji trong caption, cách chấm câu, hay khác biệt phong cách. Chỉ chặn đúng 8 điều trên.

Ngoài việc chặn, chấm thêm — KHÔNG DÙNG để chặn, chỉ để cảnh báo nhẹ — theo đúng 3 tiêu chí trong bộ 4C của writing-style.md (Clear, Concise, Compelling; Credible đã gộp vào điều 8 ở trên): nếu bài yếu rõ rệt ở tiêu chí nào trong 3 tiêu chí đó, ghi ngắn gọn lý do vào "canhBao4C"; nếu bài ổn ở cả 3 thì để chuỗi rỗng. Đừng bịa lỗi để có cái ghi — phần lớn bài nên có "canhBao4C" rỗng.

${ds}

Trả về ĐÚNG một object JSON:
{"ketQua":[{"bai":1,"dat":true,"viPham":"","canhBao4C":""},{"bai":2,"dat":false,"viPham":"nêu ngắn gọn điều số mấy và vì sao","canhBao4C":""}]}`;

  const kq = await hoiGemini(prompt, {
    nhan: "Kiểm ranh giới cứng",
    maxOutputTokens: NGAN_SACH_TOKEN.kiemDuyet,
    json: true,
    truongBatBuoc: ["ketQua"],
    temperature: 0,
  });
  if (!kq) {
    // Không kiểm được thì KHÔNG cho tự duyệt — bắt buộc Âu Dương đọc tay.
    for (const b of lo) b.batBuocDuyetTay = true;
    ghiCanhBao({ muc: "vua", nguon: "Nội dung", viec: "Không kiểm được ranh giới cứng", chiTiet: `${lo.length} bài sẽ phải duyệt tay, không được tự duyệt.` });
    return;
  }
  for (const r of kq.duLieu.ketQua || []) {
    const b = lo[(r.bai || 0) - 1];
    if (!b) continue;
    if (r.dat === false) b.viPham = r.viPham || "không nêu lý do";
    // 4C (Clear/Concise/Compelling) — không chặn, chỉ báo nhẹ để Âu Dương biết
    // khi đọc tổng kết cảnh báo, không phải chờ đọc từng bài mới thấy.
    if (r.canhBao4C) {
      ghiCanhBao({
        muc: "nhe", nguon: "Nội dung", viec: "4C: bài có thể yếu",
        chiTiet: `${b.ngayDang} ${b.gioDang} "${b.tieuDe.slice(0, 40)}": ${r.canhBao4C}`,
      });
    }
  }
}

chay("Nội dung", main);
