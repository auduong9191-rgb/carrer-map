// ============================================================================
// AGENT KẾ HOẠCH — chạy thứ 7 08:00 (sau Báo cáo)
//
// Việc duy nhất: quyết định TUẦN TỚI NÓI VỀ CÁI GÌ, Ở ĐÂU, ĐỊNH DẠNG NÀO.
// Đầu ra là 35 dòng chỉ có tiêu đề + định dạng + mục tiêu + góc nhìn + căn cứ.
// KHÔNG viết caption — đó là việc của agent Nội dung, chạy trước ngày đăng 1 hôm.
//
// Toàn bộ phần PHÂN BỔ là tính toán thuần, không gọi AI. Chỉ phần viết tiêu đề
// dùng Gemini, 1 lệnh cho 5 tiêu đề của mỗi ngày (7 lệnh/tuần). Nghĩa là kế
// hoạch tuần KHÔNG BAO GIỜ hỏng vì API — hỏng lắm là thiếu tiêu đề của 1 ngày,
// chạy lại đúng ngày đó là xong.
// ============================================================================
import {
  DS, C, CL, TT, TUYEN, MUC_TIEU_TUAN, TUYEN_DUNG_TSH, TSH_CHUONG_DUNG_DUOC,
  TSH_CHI_SO_DUNG_DUOC, GOC_NHIN_CAM_VOI_TSH, KIEU_CLIP_TSH, TSH_KHONG_CAN_TINH,
  TRAN_CHAT_LIEU, TAM_GOC_NHIN, KHUNG_GIO, SO_BAI_MOI_NGAY,
  NGAN_SACH_TOKEN, NGUONG_MAU_TOI_THIEU, BIEN_DO_DIEU_CHINH, SO_LAN_BO_TOI_DA,
  HAN_DUNG_NGAY, LOAI_CO_HAN, nowVietnam, isoDateVietnam, congNgay, optionalEnv,
  timDotThang9, CLIP_TUYEN1_MOI_TUAN,
  KHUNG_BAI_DAI, TY_LE_KHUNG_UU_TIEN,
  KHUNG_DAN_TOI_TEST_THEO_DOT, KHUNG_DAN_TOI_TEST_MAC_DINH, KHUNG_MOI_MUA_DOT_4,
} from "./lib/cau-hinh.mjs";
import {
  docTatCa, taoTrang, capNhatTrang, propTitle, propText, propSelect, propDate, propNumber,
  layTitle, layText, laySelect, layNumber, layDate, gomIds, docNoiDungTrang,
} from "./lib/notion.mjs";
import { hoiGemini } from "./lib/gemini.mjs";
import { guiTin } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

async function main() {
  const homNay = nowVietnam();

  // Ngày bắt đầu tuần kế hoạch: mặc định Chủ nhật kế tiếp (T7 lên kế hoạch cho
  // CN → T7 tuần sau). Ghi đè bằng PLAN_START_DATE khi cần chạy bù.
  const ghiDe = optionalEnv("PLAN_START_DATE", "");
  const batDau = ghiDe ? new Date(`${ghiDe}T00:00:00.000Z`) : chuNhatKeTiep(homNay);
  const soNgay = parseInt(optionalEnv("PLAN_NUM_DAYS", "7"), 10) || 7;
  console.log(`Lên kế hoạch ${soNgay} ngày từ ${isoDateVietnam(batDau)}`);

  console.log("1. Đọc mục tiêu tuần Âu Dương đặt + chỉ thị điều chỉnh từ báo cáo...");
  const { mucTieuTuan, ghiChuTuan } = await docCauHinhTuan();
  const chiThi = await docChiThi();
  console.log(`   -> Mục tiêu tuần: ${mucTieuTuan || "(chưa đặt — chạy tỷ trọng mặc định)"}`);
  if (ghiChuTuan) console.log(`   -> Ghi chú định hướng: ${ghiChuTuan}`);
  console.log(`   -> ${chiThi.length} chỉ thị điều chỉnh từ báo cáo`);

  console.log("2. Đọc kho chủ đề (đã phân trang, đã loại chất liệu hết hạn)...");
  const kho = await docKhoChuDe(homNay);
  console.log(`   -> ${kho.dung.length} chất liệu dùng được, ${kho.hetHan.length} hết hạn`);

  console.log("2b. Đọc kho thần số học (kho mới Career Map for Teen, dự phòng GEIN gốc)...");
  const khoTSH = await docKhoTSH();
  console.log(`   -> ${khoTSH.length} mục thần số học (${TSH_CHI_SO_DUNG_DUOC.join(", ")}) cho tuyến ${TUYEN_DUNG_TSH.join(", ")}`);
  if (khoTSH.length && khoTSH.length < 40) {
    ghiCanhBao({
      muc: "vua", nguon: "Kế hoạch", viec: "Kho thần số học hẹp",
      chiTiet: `chỉ ${khoTSH.length} mục cho ~26 bài/tuần — sẽ lặp lại chất liệu trong vòng 2 tuần`,
    });
  }
  if (kho.dung.length < 10) {
    ghiCanhBao({ muc: "nang", nguon: "Kế hoạch", viec: "Kho chủ đề gần cạn", chiTiet: `chỉ còn ${kho.dung.length} chất liệu dùng được` });
  }

  console.log("3. Đánh dấu chất liệu hết hạn...");
  for (const f of kho.hetHan) {
    await capNhatTrang(f.pageId, { [CL.trangThai]: propSelect("Hết hạn") });
  }

  console.log("4. Đọc kho tiêu đề để dành + tổ hợp đã dùng gần đây...");
  const deDanh = await docKhoTieuDe();
  const daDung = await docToHopDaDung(homNay);
  console.log(`   -> ${deDanh.length} chủ đề để dành, ${daDung.size} tổ hợp (chất liệu × góc nhìn) đã dùng`);

  console.log("5. Phân bổ 35 slot — thuần tính toán, không gọi AI...");
  const dot = timDotThang9(isoDateVietnam(batDau));
  if (dot) {
    console.log(`   -> Tuần này rơi vào ĐỢT ${dot.dot} của kế hoạch tháng 9 (${dot.tuBatDau} → ${dot.denHet}). Dùng thẳng bảng Bài viết đã chốt, bỏ qua MUC_TIEU_TUAN cho phần khối lượng.`);
    if (mucTieuTuan && mucTieuTuan !== dot.mucTieuTuanDuKien) {
      ghiCanhBao({
        muc: "vua", nguon: "Kế hoạch", viec: "Mục tiêu tuần lệch với kế hoạch tháng 9",
        chiTiet: `Đợt ${dot.dot} dự kiến "${dot.mucTieuTuanDuKien}" nhưng Notion đang đặt "${mucTieuTuan}". Vẫn chạy theo bảng đợt ${dot.dot} — kiểm lại ô "Mục tiêu tuần" nếu đây không phải chủ đích.`,
      });
    }
  }
  const tyTrongBaiViet = tinhTyTrongBaiViet(chiThi, mucTieuTuan, dot);
  console.log(`   -> Bài viết/tuần (21 tổng): ${Object.entries(tyTrongBaiViet).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  console.log(`   -> Clip/tuần (cố định, chỉ tuyến 1): ${CLIP_TUYEN1_MOI_TUAN}`);
  const slots = phanBo({ batDau, soNgay, tyTrongBaiViet, dot, kho: kho.dung, khoTSH, deDanh, daDung, chiThi });
  console.log(`   -> ${slots.length} slot: ${slots.filter((s) => s.dinhDang === "Clip").length} Clip, ${slots.filter((s) => s.dinhDang === "Bài viết").length} Bài viết`);

  console.log("6. Viết tiêu đề — 1 lệnh Gemini cho mỗi ngày...");
  const theoNgay = {};
  for (const s of slots) (theoNgay[s.ngayDang] ||= []).push(s);
  for (const [ngay, ds] of Object.entries(theoNgay)) {
    await vietTieuDe(ngay, ds, mucTieuTuan, ghiChuTuan);
  }

  console.log("7. Ghi vào bảng Kế hoạch tuần...");
  let soGhi = 0;
  for (const s of slots) {
    if (!s.tieuDe) {
      ghiCanhBao({ muc: "vua", nguon: "Kế hoạch", viec: "Slot không có tiêu đề", chiTiet: `${s.ngayDang} ${s.gioDang}` });
      continue;
    }
    await taoTrang({
      dataSourceId: DS.keHoachTuan,
      properties: {
        [C.tieuDe]: propTitle(s.tieuDe),
        [C.ngayDang]: propDate(s.ngayDang),
        [C.gioDang]: propSelect(s.gioDang),
        [C.dinhDang]: propSelect(s.dinhDang),
        [C.tuyen]: propSelect(s.tuyenTen),
        [C.gocNhin]: propSelect(s.gocNhin),
        [C.chatLieuNguon]: propText(await dungChatLieuNguon(s.chatLieu)),
        [C.canCu]: propText(s.canCu),
        [C.trangThai]: propSelect(TT.choDuyetChuDe),
        [C.soVongVietLai]: propNumber(0),
      },
    });
    soGhi++;
  }

  // Chốt chặn cuối: chạy xong mà không đẻ ra dòng nào thì đó là HỎNG, không phải
  // "không có việc". Ném lỗi để job GitHub Actions đỏ lên. Bản trước im lặng đi qua
  // chỗ này và báo Success với 0 dòng — mất nguyên một ngày mới phát hiện.
  if (soGhi === 0) {
    throw new Error(
      `Kế hoạch phân bổ được ${slots.length} slot nhưng ghi được 0 dòng vào Notion. ` +
      `Gần như chắc chắn toàn bộ lệnh viết tiêu đề của Gemini đều hỏng — xem các dòng ` +
      `cảnh báo "Gemini hỏng sau khi đã thử lại" ở trên để biết lý do thật.`
    );
  }
  if (soGhi < slots.length * 0.8) {
    ghiCanhBao({
      muc: "nang", nguon: "Kế hoạch", viec: "Thiếu quá nhiều tiêu đề",
      chiTiet: `chỉ ghi được ${soGhi}/${slots.length} dòng`,
    });
  }

  await guiTin(
    `🗂 <b>KẾ HOẠCH TUẦN ${isoDateVietnam(batDau)}</b>\n` +
    `${soGhi} chủ đề đã sẵn sàng · ${slots.filter((s) => s.dinhDang === "Clip").length} Clip · ${slots.filter((s) => s.dinhDang === "Bài viết").length} Bài viết\n\n` +
    `🎯 Mục tiêu tuần: ${mucTieuTuan || "<i>chưa đặt — chạy tỷ trọng mặc định</i>"}\n` +
    (ghiChuTuan ? `📝 ${ghiChuTuan}\n` : "") +
    (chiThi.length ? `📈 Đã áp dụng ${chiThi.length} điều chỉnh từ báo cáo\n` : "") +
    `\nVào Notion duyệt chủ đề. Bài của Chủ nhật và thứ 2 sẽ được viết chi tiết chiều nay lúc 15:00.`
  );
  console.log(`Hoàn tất. Đã tạo ${soGhi} dòng chờ duyệt chủ đề.`);
}

// ==================== ĐỌC DỮ LIỆU ====================
function chuNhatKeTiep(d) {
  const thu = d.getUTCDay();
  const them = thu === 0 ? 7 : 7 - thu;
  const r = congNgay(d, them);
  return new Date(`${isoDateVietnam(r)}T00:00:00.000Z`);
}

// Hai thứ khác nhau, đừng gộp:
//   "Mục tiêu tuần"          = select, MÁY ĐỌC ĐƯỢC, xô lệch tỷ trọng 7 tuyến.
//   "Ghi chú định hướng tuần" = text tự do, chỉ nhét vào prompt viết tiêu đề.
// Trước 21/8 chỉ có ô text, nên "mục tiêu tuần" thực chất KHÔNG đổi tỷ trọng gì cả —
// nó chỉ là một câu gợi ý cho Gemini. Giờ mới có hiệu lực thật.
async function docCauHinhTuan() {
  try {
    const rows = await docTatCa(DS.cauHinhTuan, { page_size: 1 });
    const p = rows[0]?.properties;
    if (!p) return { mucTieuTuan: "", ghiChuTuan: "" };
    const mt = laySelect(p["Mục tiêu tuần"]) || "";
    if (mt && !(mt in MUC_TIEU_TUAN)) {
      ghiCanhBao({
        muc: "vua", nguon: "Kế hoạch", viec: "Mục tiêu tuần không nhận ra",
        chiTiet: `"${mt}" không có trong MUC_TIEU_TUAN — chạy tỷ trọng mặc định`,
      });
    }
    return {
      mucTieuTuan: mt in MUC_TIEU_TUAN ? mt : "",
      ghiChuTuan: layText(p["Ghi chú định hướng tuần"]) || "",
    };
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Kế hoạch", viec: "Không đọc được cấu hình tuần", chiTiet: err.message });
    return { mucTieuTuan: "", ghiChuTuan: "" };
  }
}

async function docChiThi() {
  if (!DS.chiThi) return [];
  try {
    const rows = await docTatCa(DS.chiThi);
    return rows
      .map((r) => ({
        chieu: laySelect(r.properties["Chiều"]),
        giaTri: layTitle(r.properties["Giá trị"]),
        heSo: layNumber(r.properties["So với trung bình"]),
        mau: layNumber(r.properties["Mẫu"]),
        hanhDong: layText(r.properties["Hành động"]),
        tuan: layDate(r.properties["Tuần"]),
      }))
      .filter((c) => c.chieu && c.mau >= NGUONG_MAU_TOI_THIEU);
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Kế hoạch", viec: "Không đọc được chỉ thị điều chỉnh", chiTiet: err.message });
    return [];
  }
}

async function docKhoChuDe(homNay) {
  const rows = await docTatCa(DS.khoChuDe);
  const dung = [], hetHan = [];
  const hanChot = isoDateVietnam(congNgay(homNay, -HAN_DUNG_NGAY));
  for (const r of rows) {
    const p = r.properties;
    const f = {
      pageId: r.id,
      tieuDe: layTitle(p[CL.chuDe]),
      ngoNhan: layText(p[CL.ngoNhan]),
      suThat: layText(p[CL.suThat]),
      gocNhinMoi: layText(p[CL.gocNhinMoi]),
      chatLieuThat: layText(p[CL.chatLieuThat]),
      loai: laySelect(p[CL.loaiChatLieu]),
      nguon: layUrlAnToan(p[CL.nguonThamKhao]),
      soLanDaDung: layNumber(p[CL.soLanDaDung]),
      diem: layNumber(p[CL.diemHieuQua]),
      trangThai: laySelect(p[CL.trangThai]),
      // Mốc tính hạn là cột "Ngày" của chất liệu, KHÔNG phải ngày tạo dòng Notion.
      // 58 chất liệu nhập từ CSV đều có created_time là hôm nhập, nên nếu tính theo
      // created_time thì tin thời sự từ năm ngoái cũng được coi là mới tinh.
      taoLuc: layDate(p[CL.ngay]) || r.created_time?.slice(0, 10) || "",
    };
    if (!f.tieuDe) continue;
    if (f.trangThai === "Hết hạn" || f.trangThai === "Từ chối") continue;
    // Hạn 90 ngày chỉ áp cho chất liệu thời sự. Case study và quan điểm cá nhân
    // của Âu Dương dùng vĩnh viễn.
    if (LOAI_CO_HAN.includes(f.loai) && f.taoLuc && f.taoLuc < hanChot) hetHan.push(f);
    else dung.push(f);
  }
  // Ưu tiên chất liệu ít dùng, có xét điểm hiệu quả. Chất liệu chưa có dữ liệu
  // (điểm 0) không bị thiệt.
  const diemMax = Math.max(0, ...dung.map((f) => f.diem || 0));
  for (const f of dung) {
    const tuongDoi = diemMax > 0 ? (f.diem || 0) / diemMax : 0;
    f._khoa = f.soLanDaDung - tuongDoi * 3;
  }
  dung.sort((a, b) => a._khoa - b._khoa);
  return { dung, hetHan };
}

// 26/8: đổi nguồn. Trước đây tshMaster là bảng đã bổ nhỏ theo cột (chỉ số/con số ở
// property, nội dung ở property "Nội dung chi tiết"). Giờ tshMaster trỏ tới kho MỚI
// "Career Map for Teen" — nội dung nằm trong THÂN TRANG, không phải property, giống
// hệt cấu trúc của tshDuPhong (thư viện GEIN gốc). Đọc property trước (rẻ, 1 lệnh cho
// cả bảng), CHƯA tải nội dung thân trang ở bước này — chỉ tải cho đúng những mục thực
// sự được chọn vào một bài (xem dungChatLieuNguon), để không phải gọi API thân trang
// cho toàn bộ ~270 mục mỗi tuần trong khi một tuần chỉ dùng ~40-50 mục.
//
// Xếp kho mới lên TRƯỚC, kho dự phòng NỐI VÀO SAU. Con trỏ xoay vòng trong
// chonChatLieu() vì vậy tự động ưu tiên rút kho mới; khi một tuần rút vượt quá độ
// dài kho mới, phần dư mới tràn sang kho dự phòng. Đây là lựa chọn Âu Dương đã chọn
// ngày 26/8 (xem claude/doi-nguon-tsh-sang-kho-career-map-for-teen.md).
async function docKhoTSH() {
  const moi = await docNguonTSH(DS.tshMaster, mapNguonTSHMoi, "kho mới (Career Map for Teen)");
  const duPhong = await docNguonTSH(DS.tshDuPhong, mapNguonTSHDuPhong, "kho dự phòng (GEIN gốc)");
  return [...moi, ...duPhong];
}

async function docNguonTSH(dataSourceId, map, nhanLog) {
  if (!dataSourceId) return [];
  try {
    const rows = await docTatCa(dataSourceId);
    const ds = rows
      .map(map)
      .filter((x) => x && x.tieuDe && x.soKyTu >= 150 && TSH_CHI_SO_DUNG_DUOC.includes(x.chiSo));
    // Xáo theo pageId để không phải tuần nào cũng ra đúng thứ tự Notion trả về.
    ds.sort((a, b) => (a.pageId < b.pageId ? -1 : 1));
    return ds;
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Kế hoạch", viec: `Không đọc được ${nhanLog}`, chiTiet: err.message });
    return [];
  }
}

// Kho mới: cột "Loại" = "10 Chỉ số" (tổng quan mỗi chỉ số) hoặc "12 Con số Đường đời"
// (chi tiết theo từng con số, luôn thuộc chỉ số Đường đời) hoặc "Khung triết lý"
// (KHÔNG phải thần số học — loại bỏ ở đây). suThat để rỗng, tải sau (xem trên).
function mapNguonTSHMoi(r) {
  const p = r.properties;
  const loai = laySelect(p["Loại"]);
  if (loai === "Khung triết lý") return null;
  const nhom = layText(p["Nhóm / Chỉ số"]);
  return {
    pageId: r.id,
    nguon: "TSH",
    tieuDe: layTitle(p["Tiêu đề"]),
    suThat: "",
    chiSo: loai === "12 Con số Đường đời" ? "Đường đời" : nhom,
    conSo: loai === "12 Con số Đường đời" ? nhom : "Tổng quan",
    soKyTu: layNumber(p["Số ký tự"]),
    soLanDaDung: 0,
    diem: 0,
  };
}

// Kho dự phòng (thư viện GEIN gốc, 228 mục) — cấu trúc cũ, xem
// claude/kho-than-so-hoc-gein-nguon-dung-chung.md trong project.
function mapNguonTSHDuPhong(r) {
  const p = r.properties;
  return {
    pageId: r.id,
    nguon: "TSH",
    tieuDe: layTitle(p["Chỉ số & Con số"]),
    suThat: "",
    chiSo: laySelect(p["Chỉ số"]),
    conSo: laySelect(p["Con số"]),
    soKyTu: layNumber(p["Số ký tự"]),
    soLanDaDung: 0,
    diem: 0,
  };
}

// LỖ HỔNG 21/8: cột "Chất liệu nguồn" trước nay CHỈ chứa tiêu đề chất liệu + [ids:].
// Agent viết bài đọc đúng dòng đầu của cột này, nghĩa là nó viết 300-500 chữ chỉ từ
// một cái tiêu đề — toàn bộ "Sự thật / Cơ chế thật" và nội dung thần số học không hề
// tới tay nó. Nay nhét luôn phần nội dung vào sau dòng [ids:], trong trần 2.000 ký tự
// của một ô rich_text Notion.
async function dungChatLieuNguon(chatLieu) {
  // Chất liệu TSH chưa có nội dung (xem docKhoTSH) — tải đúng lúc này, chỉ cho
  // mục thực sự được chọn. Ghi thẳng vào f.suThat nên nếu mục này còn được chọn
  // lại ở bài khác trong cùng lần chạy thì không tải lại lần hai.
  for (const f of chatLieu) {
    if (f.nguon === "TSH" && !f.suThat) {
      try {
        f.suThat = await docNoiDungTrang(f.pageId);
      } catch (err) {
        ghiCanhBao({
          muc: "nhe", nguon: "Kế hoạch", viec: "Không đọc được nội dung trang thần số học",
          chiTiet: `${f.tieuDe} (${f.pageId}): ${err.message}`,
        });
        f.suThat = "";
      }
    }
  }
  const dau = gomIds(chatLieu.map((f) => f.tieuDe), chatLieu.map((f) => f.pageId));
  const than = chatLieu.map((f, i) => {
    const tran = i === 0 ? TRAN_CHAT_LIEU.chinh : TRAN_CHAT_LIEU.phu;
    const noi = [f.ngoNhan, f.suThat, f.gocNhinMoi, f.chatLieuThat]
      .filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (!noi) return "";
    return `--- ${f.tieuDe}${f.nguon === "TSH" ? ` (thần số học · ${f.chiSo || f.conSo || ""})` : ""} ---\n${noi.slice(0, tran)}`;
  }).filter(Boolean).join("\n");
  return `${dau}\n${than}`.slice(0, 1950);
}

function layUrlAnToan(p) {
  return p?.url || "";
}

async function docKhoTieuDe() {
  if (!DS.khoTieuDe) return [];
  try {
    const rows = await docTatCa(DS.khoTieuDe);
    return rows
      .map((r) => ({
        pageId: r.id,
        tieuDe: layTitle(r.properties[C.tieuDe]),
        tuyen: laySelect(r.properties[C.tuyen]),
        gocNhinDaDung: laySelect(r.properties[C.gocNhin]),
        chatLieuNguon: layText(r.properties[C.chatLieuNguon]),
        soLanBo: layNumber(r.properties["Số lần bị bỏ"]),
        lyDo: layText(r.properties["Lý do bỏ"]),
      }))
      .filter((t) => t.tieuDe && t.soLanBo < SO_LAN_BO_TOI_DA);
  } catch { return []; }
}

// Không lặp lại tổ hợp (chất liệu × góc nhìn) trong 60 ngày gần nhất.
// 27/8: bảng đã gộp làm 1 — trước đây phải đọc riêng cả Lưu trữ/Nội dung/Chờ viết
// vì chúng là 3 bảng khác nhau, giờ chỉ còn một nơi để đọc.
async function docToHopDaDung(homNay) {
  const tap = new Set();
  const tu = isoDateVietnam(congNgay(homNay, -60));
  try {
    const rows = await docTatCa(DS.noiDung, {
      filter: { property: C.ngayDang, date: { on_or_after: tu } },
    });
    for (const r of rows) {
      const gn = laySelect(r.properties[C.gocNhin]);
      const ids = layText(r.properties[C.chatLieuNguon]).match(/\[ids:([^\]]*)\]/)?.[1] || "";
      for (const id of ids.split(",").map((s) => s.trim()).filter(Boolean)) tap.add(`${id}|${gn}`);
    }
  } catch { /* bảng chưa tồn tại thì bỏ qua */ }
  return tap;
}

// ==================== PHÂN BỔ ====================
// Cập nhật 27/8/2026: Clip và Bài viết giờ được phân bổ RIÊNG, không còn chung một
// tỷ trọng rồi suy ra tỷ lệ Clip/Bài viết theo t.clip/(t.clip+t.baiViet) như bản cũ.
// Lý do: Clip giờ CỐ ĐỊNH 14/tuần ở tuyến 1, không được phép trôi theo Mục tiêu tuần
// hay theo đợt — nếu vẫn tính theo tỷ lệ cũ thì mỗi lần tổng slot tuyến 1 đổi (do
// Mục tiêu tuần cộng/trừ), số Clip cũng đổi theo, phá đúng cái đã chốt "14 Clip/tuần
// cố định, không đổi theo đợt". Hàm này chỉ còn tính phần BÀI VIẾT (21/tuần).
function tinhTyTrongBaiViet(chiThi, mucTieuTuan, dot) {
  // Đang trong 1 trong 4 đợt tháng 9/2026 đã chốt tay — dùng thẳng bảng đó, bỏ qua
  // toàn bộ phần bên dưới. Xem DOT_THANG_9 trong cau-hinh.mjs.
  if (dot) return { ...dot.baiViet };

  const goc = {};
  for (const t of TUYEN) goc[t.ten] = t.baiViet;

  // Bước 1 — MỤC TIÊU TUẦN Âu Dương đặt. Đây là tiếng nói MẠNH NHẤT: nó đi trước
  // và không bị chặn biên độ ±30%, vì đó là chủ đích của người, không phải suy đoán
  // từ số liệu.
  //
  // Sàn hạ về 0 (trước 27/8 là sàn 1): tuyến "Mời mua" nay phải được phép về 0 hẳn
  // ngoài giai đoạn bán hàng — kế hoạch 30 ngày chốt rõ BoFu chỉ chạy khi có chủ đích,
  // không rải nhẹ quanh năm cho "khỏi lãng phí" như triết lý cũ.
  const dich = MUC_TIEU_TUAN[mucTieuTuan];
  if (dich) {
    for (const [ten, delta] of Object.entries(dich)) {
      if (ten in goc) goc[ten] = Math.max(0, goc[ten] + delta);
    }
  }

  // Bước 2 — chỉ thị tự động từ báo cáo tuần trước. Chặn hai đầu: không đổi quá
  // ±30%. Chấp nhận cả tên cũ "Mục tiêu" của các dòng chỉ thị ghi trước 21/8.
  for (const c of chiThi.filter((x) => x.chieu === "Tuyến nội dung" || x.chieu === "Mục tiêu")) {
    if (!(c.giaTri in goc)) continue;
    const hienTai = goc[c.giaTri] || 0;
    const mong = c.heSo >= 1 ? hienTai * (1 + BIEN_DO_DIEU_CHINH) : hienTai * (1 - BIEN_DO_DIEU_CHINH);
    goc[c.giaTri] = Math.max(0, Math.round(mong));
  }

  // Chuẩn hoá về đúng 21 Bài viết/tuần (35 tổng − 14 Clip cố định).
  //
  // LỖI 21/8 (vẫn áp dụng): bù phần dư vào tuyến ĐANG ĐÔNG NHẤT, không dồn vào
  // tuyến cuối danh sách — tuyến cuối có thể đang ở tỷ trọng 0.
  const soBaiVietTuan = SO_BAI_MOI_NGAY * 7 - CLIP_TUYEN1_MOI_TUAN;
  const tong = Object.values(goc).reduce((a, b) => a + b, 0) || 1;
  const kq = {};
  for (const ten of Object.keys(goc)) kq[ten] = Math.round((goc[ten] / tong) * soBaiVietTuan);
  const lech = soBaiVietTuan - Object.values(kq).reduce((a, b) => a + b, 0);
  if (lech !== 0) {
    const donNhat = Object.keys(kq).sort((x, y) => kq[y] - kq[x])[0];
    kq[donNhat] = Math.max(0, kq[donNhat] + lech);
  }
  return kq;
}

// Xoay khung viết dài theo tỷ lệ ưu tiên/phụ (KHUNG_BAI_DAI), bằng bộ đếm mỗi
// tuyến — không để mỗi bài tự chọn ngẫu nhiên (xem chú thích ở cau-hinh.mjs).
function chonKhungBaiDai(tuyenTen, demKhung) {
  const cfg = KHUNG_BAI_DAI[tuyenTen];
  if (!cfg) return null;
  const d = (demKhung[tuyenTen] ||= { uuTien: 0, phu: 0 });
  const tong = d.uuTien + d.phu || 1;
  const chonUuTien = d.uuTien / tong <= TY_LE_KHUNG_UU_TIEN;
  d[chonUuTien ? "uuTien" : "phu"]++;
  return chonUuTien ? cfg.uuTien : cfg.phu;
}

function phanBo({ batDau, soNgay, tyTrongBaiViet, dot, kho, khoTSH, deDanh, daDung, chiThi }) {
  // Dựng danh sách "khe": Clip trước (cố định 14, chỉ tuyến 1), rồi Bài viết theo
  // tyTrongBaiViet trên toàn bộ 7 tuyến.
  const khe = [];
  const tuyen1 = TUYEN.find((t) => t.id === 1);
  for (let i = 0; i < CLIP_TUYEN1_MOI_TUAN; i++) khe.push({ tuyen: tuyen1, dinhDang: "Clip" });
  for (const t of TUYEN) {
    const soBai = tyTrongBaiViet[t.ten] || 0;
    for (let i = 0; i < soBai; i++) khe.push({ tuyen: t, dinhDang: "Bài viết" });
  }
  // Trộn đều để không dồn cùng một mục tiêu vào liền nhau.
  khe.sort((a, b) => (a.tuyen.id * 7 + khe.indexOf(a)) % 11 - (b.tuyen.id * 7 + khe.indexOf(b)) % 11);

  const demKhung = {};   // xoay 60/40 khung bài dài, riêng theo tuyến
  let demMoiMua = 0;     // xoay PASTOR → FAB → PAS trong đợt 4, theo đúng thứ tự

  // Khung giờ nào ưu tiên Clip — có thể bị chỉ thị từ báo cáo đổi.
  const gioUuTienClip = new Set(["11:30", "20:00", "21:30"]);
  for (const c of chiThi.filter((x) => x.chieu === "Khung giờ")) {
    if (/clip/i.test(c.hanhDong)) gioUuTienClip.add(c.giaTri);
    else if (/bài viết/i.test(c.hanhDong)) gioUuTienClip.delete(c.giaTri);
  }

  const conLai = [...khe];
  const conLaiDeDanh = [...deDanh];
  const conTro = {};
  const demGocNhin = {};   // đếm góc nhìn đã dùng trong tuần, để rải đều 8 góc
  const demKieuClip = { n: 0 };  // xoay vòng 4 kiểu clip thần số học
  const slots = [];

  for (let d = 0; d < soNgay; d++) {
    const ngay = isoDateVietnam(congNgay(batDau, d));
    for (const gio of KHUNG_GIO) {
      const muonClip = gioUuTienClip.has(gio);
      let i = conLai.findIndex((k) => (k.dinhDang === "Clip") === muonClip);
      if (i === -1) i = 0;
      const k = conLai.splice(i, 1)[0];
      if (!k) continue;

      // Ưu tiên tái dùng chủ đề trong kho để dành — nhưng BẮT BUỘC đổi góc nhìn.
      const j = conLaiDeDanh.findIndex((x) => x.tuyen === k.tuyen.ten);
      const taiDung = j !== -1 ? conLaiDeDanh.splice(j, 1)[0] : null;

      const chatLieu = chonChatLieu(kho, khoTSH, k.tuyen, conTro);
      const gocNhin = chonGocNhin({ chatLieu, daDung, tranh: taiDung?.gocNhinDaDung, chiThi, dem: demGocNhin });

      // Clip dùng chất liệu thần số học thì nhận thêm một KIỂU CLIP, xoay vòng đều.
      const laTSH = chatLieu.some((f) => f.nguon === "TSH");
      let kieuClip = null;
      if (laTSH && k.dinhDang === "Clip") {
        kieuClip = KIEU_CLIP_TSH[demKieuClip.n % KIEU_CLIP_TSH.length];
        demKieuClip.n++;
      }

      // Khung viết — chỉ áp dụng cho Bài viết, xem cau-hinh.mjs.
      let khungViet = null;
      if (k.dinhDang === "Bài viết") {
        if (k.tuyen.ten === "Dẫn tới test") {
          const kd = (dot && KHUNG_DAN_TOI_TEST_THEO_DOT[dot.dot]) || KHUNG_DAN_TOI_TEST_MAC_DINH;
          khungViet = kd.khung;
        } else if (k.tuyen.ten === "Mời mua" && dot?.dot === 4) {
          khungViet = KHUNG_MOI_MUA_DOT_4[demMoiMua % KHUNG_MOI_MUA_DOT_4.length];
          demMoiMua++;
        } else if (KHUNG_BAI_DAI[k.tuyen.ten]) {
          khungViet = chonKhungBaiDai(k.tuyen.ten, demKhung);
        }
      }

      slots.push({
        ngayDang: ngay,
        gioDang: gio,
        dinhDang: k.dinhDang,
        kieuClip,
        khungViet,
        tuyenSo: k.tuyen.id,
        tuyenTen: k.tuyen.ten,
        gocNhin,
        chatLieu,
        taiDung,
        canCu: dungCanCu(k.tuyen, gocNhin, chiThi, taiDung, khungViet),
      });
      for (const f of chatLieu) daDung.add(`${f.pageId}|${gocNhin}`);
    }
  }
  return slots;
}

function chonChatLieu(kho, khoTSH, tuyen, conTro) {
  // Mỗi tuyến có một con trỏ riêng, xoay vòng trong danh sách đã sắp theo
  // "ít dùng nhất trước".
  //
  // 21/8: bỏ bộ lọc theo cột "Mục tiêu phù hợp" của Kho chủ đề. Cột đó đã bị xoá —
  // 58/62 dòng để trống nên bộ lọc gần như không lọc gì, mà lại bắt Âu Dương phân
  // loại tay từng chất liệu. Nay mọi chất liệu dùng được cho mọi tuyến; việc tuyến
  // nào nặng nhẹ do "Mục tiêu tuần" quyết.
  // Tuyến nói về con người thì rút từ kho thần số học (kho mới + kho dự phòng nối
  // liền, xem docKhoTSH) — nếu kho đó rỗng thì rơi về Kho chủ đề, không để tuyến
  // nào chạy không.
  const dungTSH = TUYEN_DUNG_TSH.includes(tuyen.ten) && khoTSH.length > 0;
  const nguon = dungTSH ? khoTSH : kho;
  if (nguon.length === 0) return [];
  const key = tuyen.ten;
  conTro[key] = (conTro[key] || 0) % nguon.length;
  const chinh = nguon[conTro[key]];
  conTro[key]++;
  const phu = nguon[conTro[key] % nguon.length];
  conTro[key]++;
  return phu && phu.pageId !== chinh.pageId ? [chinh, phu] : [chinh];
}

// LỖI A-23: bản cũ duyệt 8 góc nhìn theo THỨ TỰ CỐ ĐỊNH và lấy góc đầu tiên chưa
// dùng với chất liệu đó. Chất liệu nào cũng mới → góc đầu danh sách luôn thắng.
// Kế hoạch tuần 23/8 ra 12/35 bài "Số liệu", còn "So sánh thế hệ" và "Từ phía con"
// KHÔNG XUẤT HIỆN LẦN NÀO. Cả tuần đọc như bản tin điểm chuẩn.
//
// Sửa: đếm số lần mỗi góc đã dùng TRONG TUẦN và luôn ưu tiên góc đang dùng ít nhất.
// Chỉ thị từ báo cáo vẫn có tiếng nói, nhưng chỉ là điểm cộng/trừ chứ không còn
// quyền quyết định tuyệt đối.
function chonGocNhin({ chatLieu, daDung, tranh, chiThi, dem }) {
  // Chất liệu thần số học thì loại thẳng các góc nhìn sinh ra tin bịa.
  const laTSH = chatLieu.some((f) => f.nguon === "TSH");
  const giam = new Set(chiThi.filter((c) => c.chieu === "Góc nhìn" && c.heSo < 1).map((c) => c.giaTri));
  const tang = new Set(chiThi.filter((c) => c.chieu === "Góc nhìn" && c.heSo >= 1).map((c) => c.giaTri));
  const id = chatLieu[0]?.pageId || "";

  const diem = (g) => (dem[g] || 0) + (tang.has(g) ? -1.5 : 0) + (giam.has(g) ? 1.5 : 0);

  const ungVien = TAM_GOC_NHIN.filter(
    (g) => g !== tranh && !(laTSH && GOC_NHIN_CAM_VOI_TSH.includes(g))
  );
  const chuaDung = ungVien.filter((g) => !daDung.has(`${id}|${g}`));
  const nguon = chuaDung.length ? chuaDung : ungVien;
  nguon.sort((a, b) => diem(a) - diem(b) || TAM_GOC_NHIN.indexOf(a) - TAM_GOC_NHIN.indexOf(b));

  const chon = nguon[0] || ungVien[0] || TAM_GOC_NHIN[0];
  dem[chon] = (dem[chon] || 0) + 1;
  return chon;
}

function dungCanCu(tuyen, gocNhin, chiThi, taiDung, khungViet) {
  const phan = [];
  const cMT = chiThi.find((c) => (c.chieu === "Tuyến nội dung" || c.chieu === "Mục tiêu") && c.giaTri === tuyen.ten);
  if (cMT) phan.push(`Tuyến "${tuyen.ten}" ${cMT.heSo >= 1 ? "tăng" : "giảm"} tỷ trọng — tuần qua đạt ${cMT.heSo.toFixed(1)}× reach trung bình trên mẫu ${cMT.mau} bài.`);
  const cGN = chiThi.find((c) => c.chieu === "Góc nhìn" && c.giaTri === gocNhin);
  if (cGN) phan.push(`Góc nhìn "${gocNhin}" đạt ${cGN.heSo.toFixed(1)}× (mẫu ${cGN.mau} bài).`);
  if (taiDung) phan.push(`Tái dùng chủ đề "${taiDung.tieuDe}" từ kho để dành, đổi từ góc "${taiDung.gocNhinDaDung}" sang "${gocNhin}".${taiDung.lyDo ? ` Lần trước bỏ vì: ${taiDung.lyDo}` : ""}`);
  if (phan.length === 0) phan.push(`Xoay vòng theo tỷ trọng mặc định — chưa đủ dữ liệu để điều chỉnh (cần tối thiểu ${NGUONG_MAU_TOI_THIEU} bài mỗi chiều).`);
  // Khung viết dài (mục 5.1/5.3) — nhét dạng [khung:...] để scripts/noi-dung.mjs
  // đọc lại được và ép đúng cấu trúc khi viết caption. Không thêm cột Notion mới:
  // tận dụng cột "Căn cứ" đã có sẵn, tránh phải sửa schema bảng thật.
  if (khungViet) phan.push(`Khung viết bắt buộc: ${khungViet}. [khung:${khungViet}]`);
  return phan.join(" ");
}

// ==================== VIẾT TIÊU ĐỀ ====================
async function vietTieuDe(ngay, ds, mucTieuTuan, ghiChuTuan) {
  const mota = ds.map((s, i) => {
    const cl = s.chatLieu.map((f) => `${f.tieuDe} — ${f.suThat.slice(0, 180)}`).join(" / ");
    const kieu = s.kieuClip ? ` · KIỂU CLIP: ${s.kieuClip.ten} — ${s.kieuClip.mota}. Mẫu: "${s.kieuClip.vd}"` : "";
    return `${i + 1}. [${s.dinhDang}] Tuyến: ${s.tuyenTen} · Góc nhìn: ${s.gocNhin}${kieu}\n   Chất liệu: ${cl || "(chưa có)"}`;
  }).join("\n");

  const prompt = `Bạn đặt tiêu đề cho ${ds.length} bài đăng Facebook của Tiara Edu — công ty định hướng nghề nghiệp cho học sinh 15-18 tuổi tại Việt Nam.

${mucTieuTuan ? `MỤC TIÊU TUẦN NÀY (Âu Dương đặt ra): ${mucTieuTuan}. Tiêu đề phải phục vụ mục tiêu đó.\n` : ""}${ghiChuTuan ? `GHI CHÚ ĐỊNH HƯỚNG THÊM: ${ghiChuTuan}\n` : ""}
Tiêu đề dùng để Âu Dương DUYỆT CHỦ ĐỀ, và sau đó dẫn hướng cho người viết caption. Yêu cầu:
- Tiếng Việt có dấu, 8-16 chữ, nói rõ bài sẽ nói về cái gì.
- KHÔNG giật gân, KHÔNG câu view, KHÔNG hứa hẹn quá.
- KHÔNG kết luận bố mẹ sai/cổ hủ.
- Phải khác nhau rõ rệt giữa các bài, không được na ná.
- Bám đúng góc nhìn đã chỉ định cho từng bài.
- CẤM bịa số liệu. Không đặt tiêu đề kiểu "Thống kê...", "Số liệu cho thấy...", "Nghiên cứu chỉ ra..." trừ khi chất liệu của bài đó có con số thật. Thần số học KHÔNG có thống kê.
- CẤM giọng tâm linh khi bài dùng chất liệu thần số học. Không dùng "trường năng lượng", "chuyển hóa năng lượng", "khai mở tiềm năng", "rung động", "vũ trụ". Tiara Edu nói chuyện chọn ngành, cách học và hiểu bản thân — không phải xem bói.
- Chỉ số thần số học phải luôn neo vào CHỌN NGHỀ / CÁCH HỌC / HIỂU BẢN THÂN. Tiêu đề chỉ nói về con số mà không nói nó giúp gì cho việc học và chọn ngành là tiêu đề hỏng.

HAI ĐỊNH DẠNG VIẾT KHÁC HẲN NHAU:
- [Clip] ĐƠN GIẢN, NGẮN, GỢI TÒ MÒ. Việc của clip là kéo người xem, không phải giảng bài.
  Nói đúng MỘT chỉ số với MỘT con số. Các dạng chạy tốt:
  "3 dấu hiệu cho thấy bạn là Đường đời 8" · "Sinh ngày 4 thì hợp nghề gì?"
  · "Thế mạnh mà Linh hồn 6 thường không biết mình có"
  · "Đường đời 5 hay bị nói là ham chơi — thật ra không phải"
  KHÔNG đặt tiêu đề clip dài dòng, nhiều mệnh đề, hay ghép hai ba con số vào một câu.
- [Bài viết] PHÂN TÍCH SÂU HƠN. Được phép đi vào cơ chế, nhiều tầng, dẫn từ đặc điểm
  sang nhóm ngành cụ thể, hoặc nói với bố mẹ về con mang chỉ số đó.

BA LUẬT VỀ CHỈ SỐ — sai là bài vô dụng với người xem:
1. KHÔNG LỘ CÔNG THỨC TÍNH. Không "cộng các chữ số ngày sinh lại", không "rút gọn về
   một chữ số". Người xem phải tiêu thụ được ngay, không phải làm toán.
2. NGÀY SINH thì viết thẳng theo ngày — ai cũng biết mình sinh ngày mấy, không cần tính.
   Gom mỗi clip 10 ngày sinh cho đủ tháng: "Sinh ngày 1 đến 10 hợp nghề gì?" ·
   "Sinh ngày 11 đến 20..." · "Sinh ngày 21 đến 31...".
3. CÁC CHỈ SỐ PHẢI TÍNH (Đường đời, Sứ mệnh, Linh hồn) thì ĐỐI CHIẾU BẰNG ĐẶC ĐIỂM
   TRƯỚC, đừng bắt người ta tính. Đặt tiêu đề theo hướng "nếu bạn thấy mình như thế
   này thì bạn dễ là số ...". Muốn biết chính xác thì làm bài test — đó là việc của CTA.

Danh sách bài trong ngày ${ngay}:
${mota}

Trả về ĐÚNG một object JSON, không giải thích:
{"tieuDe": ["tiêu đề bài 1", "tiêu đề bài 2", ...]}
Đúng ${ds.length} phần tử, theo đúng thứ tự trên.`;

  const kq = await hoiGemini(prompt, {
    nhan: `Tiêu đề ${ngay}`,
    maxOutputTokens: NGAN_SACH_TOKEN.tieuDe,
    json: true,
    truongBatBuoc: ["tieuDe"],
    temperature: 1.0,
  });
  if (!kq) return;
  const ds2 = Array.isArray(kq.duLieu.tieuDe) ? kq.duLieu.tieuDe : [];
  ds.forEach((s, i) => { s.tieuDe = String(ds2[i] || "").trim(); });
}

chay("Kế hoạch", main);
