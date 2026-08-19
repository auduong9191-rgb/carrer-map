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
  DS, C, CL, TT, MUC_TIEU, TAM_GOC_NHIN, KHUNG_GIO, SO_BAI_MOI_NGAY,
  NGAN_SACH_TOKEN, NGUONG_MAU_TOI_THIEU, BIEN_DO_DIEU_CHINH, SO_LAN_BO_TOI_DA,
  HAN_DUNG_NGAY, LOAI_CO_HAN, nowVietnam, isoDateVietnam, congNgay, optionalEnv,
} from "./lib/cau-hinh.mjs";
import {
  docTatCa, taoTrang, capNhatTrang, propTitle, propText, propSelect, propDate, propNumber,
  layTitle, layText, laySelect, layNumber, layDate, gomIds,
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
  const mucTieuTuan = await docMucTieuTuan();
  const chiThi = await docChiThi();
  console.log(`   -> Mục tiêu tuần: ${mucTieuTuan || "(chưa đặt — chạy theo đề xuất tự động)"}`);
  console.log(`   -> ${chiThi.length} chỉ thị điều chỉnh từ báo cáo`);

  console.log("2. Đọc kho chủ đề (đã phân trang, đã loại chất liệu hết hạn)...");
  const kho = await docKhoChuDe(homNay);
  console.log(`   -> ${kho.dung.length} chất liệu dùng được, ${kho.hetHan.length} hết hạn`);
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
  const tyTrong = tinhTyTrong(chiThi);
  const slots = phanBo({ batDau, soNgay, tyTrong, kho: kho.dung, deDanh, daDung, chiThi });
  console.log(`   -> ${slots.length} slot: ${slots.filter((s) => s.dinhDang === "Clip").length} Clip, ${slots.filter((s) => s.dinhDang === "Bài viết").length} Bài viết`);

  console.log("6. Viết tiêu đề — 1 lệnh Gemini cho mỗi ngày...");
  const theoNgay = {};
  for (const s of slots) (theoNgay[s.ngayDang] ||= []).push(s);
  for (const [ngay, ds] of Object.entries(theoNgay)) {
    await vietTieuDe(ngay, ds, mucTieuTuan);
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
        [C.mucTieu]: propSelect(s.mucTieuTen),
        [C.gocNhin]: propSelect(s.gocNhin),
        [C.chatLieuNguon]: propText(gomIds(s.chatLieu.map((f) => f.tieuDe), s.chatLieu.map((f) => f.pageId))),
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
    `🎯 Mục tiêu tuần: ${mucTieuTuan || "<i>chưa đặt — chạy theo đề xuất từ số liệu</i>"}\n` +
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

async function docMucTieuTuan() {
  try {
    const rows = await docTatCa(DS.cauHinhTuan, { page_size: 1 });
    const p = rows[0]?.properties;
    if (!p) return "";
    return layText(p["Mục tiêu / chủ đề trọng tâm tuần này"]) || "";
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Kế hoạch", viec: "Không đọc được cấu hình tuần", chiTiet: err.message });
    return "";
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
      mucTieuPhuHop: laySelect(p[CL.mucTieuPhuHop]),
    };
    if (!f.tieuDe) continue;
    if (f.trangThai === "Hết hạn") continue;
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
        mucTieu: laySelect(r.properties[C.mucTieu]),
        gocNhinDaDung: laySelect(r.properties[C.gocNhin]),
        chatLieuNguon: layText(r.properties[C.chatLieuNguon]),
        soLanBo: layNumber(r.properties["Số lần bị bỏ"]),
        lyDo: layText(r.properties["Lý do bỏ"]),
      }))
      .filter((t) => t.tieuDe && t.soLanBo < SO_LAN_BO_TOI_DA);
  } catch { return []; }
}

// Không lặp lại tổ hợp (chất liệu × góc nhìn) trong 60 ngày gần nhất.
async function docToHopDaDung(homNay) {
  const tap = new Set();
  const tu = isoDateVietnam(congNgay(homNay, -60));
  for (const ds of [DS.luuTru, DS.noiDung, DS.choViet].filter(Boolean)) {
    try {
      const rows = await docTatCa(ds, {
        filter: { property: C.ngayDang, date: { on_or_after: tu } },
      });
      for (const r of rows) {
        const gn = laySelect(r.properties[C.gocNhin]);
        const ids = layText(r.properties[C.chatLieuNguon]).match(/\[ids:([^\]]*)\]/)?.[1] || "";
        for (const id of ids.split(",").map((s) => s.trim()).filter(Boolean)) tap.add(`${id}|${gn}`);
      }
    } catch { /* bảng chưa tồn tại thì bỏ qua */ }
  }
  return tap;
}

// ==================== PHÂN BỔ ====================
function tinhTyTrong(chiThi) {
  const goc = {};
  for (const mt of MUC_TIEU) goc[mt.ten] = mt.clip + mt.baiViet;

  // Áp chỉ thị, nhưng chặn hai đầu: không đổi quá ±30%, không bao giờ về 0.
  for (const c of chiThi.filter((x) => x.chieu === "Mục tiêu")) {
    if (!(c.giaTri in goc)) continue;
    const hienTai = goc[c.giaTri];
    const mong = c.heSo >= 1 ? hienTai * (1 + BIEN_DO_DIEU_CHINH) : hienTai * (1 - BIEN_DO_DIEU_CHINH);
    goc[c.giaTri] = Math.max(1, Math.round(mong));
  }

  // Chuẩn hoá về đúng 35 bài.
  const tong = Object.values(goc).reduce((a, b) => a + b, 0) || 1;
  const dich = SO_BAI_MOI_NGAY * 7;
  const kq = {};
  let daChia = 0;
  const ten = Object.keys(goc);
  for (let i = 0; i < ten.length; i++) {
    if (i === ten.length - 1) kq[ten[i]] = Math.max(0, dich - daChia);
    else { kq[ten[i]] = Math.round((goc[ten[i]] / tong) * dich); daChia += kq[ten[i]]; }
  }
  return kq;
}

function phanBo({ batDau, soNgay, tyTrong, kho, deDanh, daDung, chiThi }) {
  // Dựng danh sách "khe" theo tỷ trọng, mỗi khe biết mục tiêu và định dạng ưa thích.
  const khe = [];
  for (const mt of MUC_TIEU) {
    const soBai = tyTrong[mt.ten] || 0;
    const tongGoc = mt.clip + mt.baiViet || 1;
    const soClip = Math.round(soBai * (mt.clip / tongGoc));
    for (let i = 0; i < soBai; i++) {
      khe.push({ mucTieu: mt, dinhDang: i < soClip ? "Clip" : "Bài viết" });
    }
  }
  // Trộn đều để không dồn cùng một mục tiêu vào liền nhau.
  khe.sort((a, b) => (a.mucTieu.id * 7 + khe.indexOf(a)) % 11 - (b.mucTieu.id * 7 + khe.indexOf(b)) % 11);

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
      const j = conLaiDeDanh.findIndex((t) => t.mucTieu === k.mucTieu.ten);
      const taiDung = j !== -1 ? conLaiDeDanh.splice(j, 1)[0] : null;

      const chatLieu = chonChatLieu(kho, k.mucTieu, conTro);
      const gocNhin = chonGocNhin({ chatLieu, daDung, tranh: taiDung?.gocNhinDaDung, chiThi, dem: demGocNhin });

      slots.push({
        ngayDang: ngay,
        gioDang: gio,
        dinhDang: k.dinhDang,
        mucTieuSo: k.mucTieu.id,
        mucTieuTen: k.mucTieu.ten,
        gocNhin,
        chatLieu,
        taiDung,
        canCu: dungCanCu(k.mucTieu, gocNhin, chiThi, taiDung),
      });
      for (const f of chatLieu) daDung.add(`${f.pageId}|${gocNhin}`);
    }
  }
  return slots;
}

function chonChatLieu(kho, mucTieu, conTro) {
  // Mỗi mục tiêu có một con trỏ riêng, xoay vòng trong danh sách đã sắp theo
  // "ít dùng nhất trước".
  const uuTien = kho.filter((f) => !f.mucTieuPhuHop || f.mucTieuPhuHop === mucTieu.ten);
  const nguon = uuTien.length >= 3 ? uuTien : kho;
  if (nguon.length === 0) return [];
  const key = mucTieu.ten;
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
  const giam = new Set(chiThi.filter((c) => c.chieu === "Góc nhìn" && c.heSo < 1).map((c) => c.giaTri));
  const tang = new Set(chiThi.filter((c) => c.chieu === "Góc nhìn" && c.heSo >= 1).map((c) => c.giaTri));
  const id = chatLieu[0]?.pageId || "";

  const diem = (g) => (dem[g] || 0) + (tang.has(g) ? -1.5 : 0) + (giam.has(g) ? 1.5 : 0);

  const ungVien = TAM_GOC_NHIN.filter((g) => g !== tranh);
  const chuaDung = ungVien.filter((g) => !daDung.has(`${id}|${g}`));
  const nguon = chuaDung.length ? chuaDung : ungVien;
  nguon.sort((a, b) => diem(a) - diem(b) || TAM_GOC_NHIN.indexOf(a) - TAM_GOC_NHIN.indexOf(b));

  const chon = nguon[0] || TAM_GOC_NHIN[0];
  dem[chon] = (dem[chon] || 0) + 1;
  return chon;
}

function dungCanCu(mucTieu, gocNhin, chiThi, taiDung) {
  const phan = [];
  const cMT = chiThi.find((c) => c.chieu === "Mục tiêu" && c.giaTri === mucTieu.ten);
  if (cMT) phan.push(`Mục tiêu "${mucTieu.ten}" ${cMT.heSo >= 1 ? "tăng" : "giảm"} tỷ trọng — tuần qua đạt ${cMT.heSo.toFixed(1)}× reach trung bình trên mẫu ${cMT.mau} bài.`);
  const cGN = chiThi.find((c) => c.chieu === "Góc nhìn" && c.giaTri === gocNhin);
  if (cGN) phan.push(`Góc nhìn "${gocNhin}" đạt ${cGN.heSo.toFixed(1)}× (mẫu ${cGN.mau} bài).`);
  if (taiDung) phan.push(`Tái dùng chủ đề "${taiDung.tieuDe}" từ kho để dành, đổi từ góc "${taiDung.gocNhinDaDung}" sang "${gocNhin}".${taiDung.lyDo ? ` Lần trước bỏ vì: ${taiDung.lyDo}` : ""}`);
  if (phan.length === 0) phan.push(`Xoay vòng theo tỷ trọng mặc định — chưa đủ dữ liệu để điều chỉnh (cần tối thiểu ${NGUONG_MAU_TOI_THIEU} bài mỗi chiều).`);
  return phan.join(" ");
}

// ==================== VIẾT TIÊU ĐỀ ====================
async function vietTieuDe(ngay, ds, mucTieuTuan) {
  const mota = ds.map((s, i) => {
    const cl = s.chatLieu.map((f) => `${f.tieuDe} — ${f.suThat.slice(0, 180)}`).join(" / ");
    return `${i + 1}. [${s.dinhDang}] Mục tiêu: ${s.mucTieuTen} · Góc nhìn: ${s.gocNhin}\n   Chất liệu: ${cl || "(chưa có)"}`;
  }).join("\n");

  const prompt = `Bạn đặt tiêu đề cho ${ds.length} bài đăng Facebook của Tiara Edu — công ty định hướng nghề nghiệp cho học sinh 15-18 tuổi tại Việt Nam.

${mucTieuTuan ? `ĐỊNH HƯỚNG TUẦN NÀY (Âu Dương đặt ra, ưu tiên bám sát): ${mucTieuTuan}\n` : ""}
Tiêu đề dùng để Âu Dương DUYỆT CHỦ ĐỀ, và sau đó dẫn hướng cho người viết caption. Yêu cầu:
- Tiếng Việt có dấu, 8-16 chữ, nói rõ bài sẽ nói về cái gì.
- KHÔNG giật gân, KHÔNG câu view, KHÔNG hứa hẹn quá.
- KHÔNG kết luận bố mẹ sai/cổ hủ.
- Phải khác nhau rõ rệt giữa các bài, không được na ná.
- Bám đúng góc nhìn đã chỉ định cho từng bài.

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
