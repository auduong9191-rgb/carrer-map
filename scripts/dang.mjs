// ============================================================================
// AGENT ĐĂNG — chạy 5 lần/ngày, đúng 5 khung giờ
//
// Việc duy nhất: biến một dòng đã duyệt thành bài thật trên Facebook.
// Media (ảnh/clip) chỉ được làm NGAY TRƯỚC KHI ĐĂNG, không làm sẵn từ trước.
//
// LỖI A-6 ĐÃ SỬA: so-sánh-và-đặt trạng thái sang "Đang đăng" TRƯỚC khi gọi
// Facebook. Trước đây đăng xong mà ghi Notion lỗi, bấm chạy lại là bài lên
// Facebook lần thứ hai.
//
// LỖI A-5 ĐÃ SỬA: bỏ hẳn fallback "prompt ảnh rỗng thì lấy caption làm prompt".
// Không dựng được ảnh thì BỎ SLOT và báo, không bao giờ đăng ảnh sai.
// ============================================================================
import { writeFile } from "node:fs/promises";
import {
  DS, C, CL, TT, KHUNG_GIO, LINK_QUIZ, LINK_CHUYEN_TIEP,
  nowVietnam, isoDateVietnam, optionalEnv, DRY_RUN,
} from "./lib/cau-hinh.mjs";
import {
  docTatCa, capNhatTrang, chuyenTrang, propText, propSelect, propUrl, propNumber,
  layTitle, layText, laySelect, layDate, layNumber, tachIds,
} from "./lib/notion.mjs";
import { dangAnh, dangReels, dangBinhLuan } from "./lib/facebook.mjs";
import { taoGiongDoc } from "./lib/gemini.mjs";
import {
  dungAnhBaiViet, chuanHoaAnhBao, dungClip, docTheChu, uocThoiLuong, chonAnhNen,
  laUrlBaiBao, timAnhTrongBai, taiVaLocAnh,
} from "./lib/media.mjs";
import { kiemAnhBaoCoDung } from "./lib/gemini.mjs";
import { guiTin } from "./lib/telegram.mjs";
import { ghiCanhBao, canhBaoNgay, chay } from "./lib/canh-bao.mjs";

async function main() {
  const gio = nowVietnam();
  const homNay = isoDateVietnam(gio);
  const khung = optionalEnv("SLOT_TIME", "") || khungGanNhat(gio);
  console.log(`Khung giờ ${khung} ngày ${homNay}`);

  const rows = await docTatCa(DS.noiDung, {
    filter: {
      and: [
        { property: C.ngayDang, date: { equals: homNay } },
        { property: C.gioDang, select: { equals: khung } },
      ],
    },
  });

  if (rows.length === 0) {
    console.log("Không có bài nào cho khung giờ này. Dừng, không đăng gì.");
    await canhBaoNgay({
      nguon: "Đăng", viec: "Bỏ lỡ khung giờ — không có bài nào sẵn sàng",
      chiTiet: `${homNay} ${khung} — bảng "Nội dung tuần này" không có dòng nào khớp ngày/giờ này. Kiểm tra agent Viết nội dung có đang chạy đúng không.`,
    });
    return;
  }
  // LỖI A-14: bản cũ dùng page_size:1 không sort — gặp trùng thì lấy đại một dòng.
  if (rows.length > 1) {
    await canhBaoNgay({
      nguon: "Đăng", viec: "Có nhiều hơn 1 bài cho cùng khung giờ",
      chiTiet: `${homNay} ${khung} có ${rows.length} dòng. Dừng lại, không đoán. Vào Notion xoá bớt.`,
    });
    return;
  }

  const bai = docDong(rows[0]);
  console.log(`Tìm thấy: "${bai.tieuDe}" (${bai.trangThai})`);

  // ---- Tự duyệt nếu quá giờ mà vẫn chưa duyệt, và bài đã qua bộ kiểm ----
  if (bai.trangThai === TT.choDuyetNoiDung) {
    if (bai.batBuocDuyetTay) {
      await canhBaoNgay({ nguon: "Đăng", viec: "Bỏ lỡ khung giờ", chiTiet: `${khung} — bài phải duyệt tay (bộ kiểm không chạy được) mà chưa được duyệt.` });
      await capNhatTrang(bai.pageId, { [C.trangThai]: propSelect(TT.bo) });
      return;
    }
    console.log("Chưa duyệt nhưng đã tới giờ và bài qua bộ kiểm — tự duyệt.");
    bai.tuDuyet = true;
    bai.trangThai = TT.daDuyet;
  }

  if (bai.trangThai !== TT.daDuyet) {
    console.log(`Trạng thái "${bai.trangThai}" — không đăng.`);
    // Đã đăng rồi (chạy trùng/chạy tay lại) thì im lặng — không phải sự cố.
    // Mọi trạng thái khác (Lỗi, Chờ viết, Bỏ...) ở đúng giờ đăng là bất thường, phải báo.
    if (bai.trangThai !== TT.daDang) {
      await canhBaoNgay({
        nguon: "Đăng", viec: "Bỏ lỡ khung giờ — bài chưa sẵn sàng để đăng",
        chiTiet: `${homNay} ${khung} — "${bai.tieuDe}" đang ở trạng thái "${bai.trangThai}", không phải "Đã duyệt". Kiểm tra lại bảng Nội dung.`,
      });
    }
    return;
  }
  if (!bai.caption) {
    await canhBaoNgay({ nguon: "Đăng", viec: "Caption trống", chiTiet: `${homNay} ${khung} — dừng để tránh đăng bài rỗng.` });
    await capNhatTrang(bai.pageId, { [C.trangThai]: propSelect(TT.loi) });
    return;
  }

  // ---- SO SÁNH VÀ ĐẶT: chốt quyền đăng trước khi gọi Facebook ----
  await capNhatTrang(bai.pageId, { [C.trangThai]: propSelect(TT.dangDang) });
  const kiemLai = await docTatCa(DS.noiDung, { filter: { property: C.gioDang, select: { equals: khung } } });
  const vanConCuaTa = kiemLai.find((r) => r.id === bai.pageId);
  if (vanConCuaTa && laySelect(vanConCuaTa.properties[C.trangThai]) !== TT.dangDang) {
    console.log("Một tiến trình khác đã nhận bài này. Dừng.");
    return;
  }

  try {
    let ketQua;
    if (bai.dinhDang === "Clip") ketQua = await dangClipBai(bai);
    else ketQua = await dangBaiViet(bai);

    // ---- Bình luận đầu tiên chứa link ----
    const link = dungLink(bai);
    try {
      await dangBinhLuan(ketQua.postId, `Làm bài test miễn phí ở đây nhé: ${link}`);
    } catch (err) {
      ghiCanhBao({ muc: "vua", nguon: "Đăng", viec: "Đăng được bài nhưng bình luận link thất bại", chiTiet: err.message });
    }

    // ---- Ghi lại kết quả ----
    await capNhatTrang(bai.pageId, {
      [C.trangThai]: propSelect(TT.daDang),
      [C.linkBai]: propUrl(ketQua.permalink),
      [C.fbPostId]: propText(ketQua.postId),
      ...(ketQua.tenAnhNen ? { [C.anhDaDung]: propText(ketQua.tenAnhNen) } : {}),
    });
    await chuyenTrang(bai.pageId, DS.luuTru);

    // ---- Cộng lượt dùng chất liệu — chỉ tính khi bài LÊN THẬT ----
    // LỖI A-15: bản cũ cộng ngay lúc lên kế hoạch, nên bài không được duyệt vẫn
    // bị tính là đã dùng, làm lệch vòng xoay chất liệu.
    await congLuotDung(bai);

    const nhan = bai.tuDuyet ? " (tự duyệt — chưa ai đọc)" : "";
    await guiTin(
      `✅ <b>${khung} đã lên sóng</b>${nhan}\n${bai.dinhDang === "Clip" ? "🎬" : "📄"} ${bai.tieuDe}\n<a href="${ketQua.permalink}">Xem bài</a>`
    );
    console.log(`Đăng thành công: ${ketQua.permalink}`);
  } catch (err) {
    await capNhatTrang(bai.pageId, { [C.trangThai]: propSelect(TT.loi), [C.goiYSua]: propText(String(err.message).slice(0, 500)) });
    await canhBaoNgay({ nguon: "Đăng", viec: `Không đăng được khung ${khung}`, chiTiet: err.message });
    throw err;
  }
}

// ==================== BÀI VIẾT ====================
async function dangBaiViet(bai) {
  // Ảnh thật từ báo CHỈ dùng cho Mục tiêu 5 (Thực trạng & phân tích).
  if (bai.tuyen === "Thực trạng & phân tích") {
    const anhBao = await thuLayAnhBao(bai);
    if (anhBao) {
      console.log("   -> Dùng ảnh thật từ báo (không dán logo, caption đã trích nguồn)");
      const buf = await chuanHoaAnhBao(anhBao.buffer);
      const kq = await dangAnh(bai.caption, buf);
      return { ...kq, tenAnhNen: `ảnh báo: ${anhBao.nguon}` };
    }
  }
  console.log("   -> Dựng ảnh từ kho ảnh nền + ghép hook");
  const hook = rutHook(bai);
  const { buffer, tenAnhNen } = await dungAnhBaiViet({ hook, hatGiong: bai.pageId });
  const kq = await dangAnh(bai.caption, buffer);
  return { ...kq, tenAnhNen };
}

// Hook = câu mở đầu caption, cắt gọn để đặt lên ảnh.
function rutHook(bai) {
  const dongDau = bai.caption.split("\n").map((s) => s.trim()).filter(Boolean)[0] || bai.tieuDe;
  const cau = dongDau.split(/(?<=[.!?…])\s+/).filter(Boolean);
  let hook = cau[0] || dongDau;
  if (hook.length < 30 && cau[1]) hook = `${hook} ${cau[1]}`;
  return hook.length > 120 ? bai.tieuDe : hook;
}

// Bốn cửa lọc — xem lib/media.mjs. Không qua đủ bốn cửa thì trả null để tự tạo ảnh.
async function thuLayAnhBao(bai) {
  const ids = tachIds(bai.chatLieuNguon);
  if (ids.length === 0) return null;
  let nguonUrls = [];
  try {
    const kho = await docTatCa(DS.khoChuDe);
    nguonUrls = kho
      .filter((r) => ids.includes(r.id))
      .map((r) => r.properties[CL.nguonThamKhao]?.url)
      .filter(Boolean);
  } catch { return null; }

  for (const url of nguonUrls) {
    // Cửa 1
    if (!laUrlBaiBao(url)) {
      ghiCanhBao({ muc: "nhe", nguon: "Đăng", viec: "Bỏ nguồn vì không phải URL bài báo", chiTiet: url });
      continue;
    }
    // Cửa 2
    const anhUrl = await timAnhTrongBai(url);
    if (!anhUrl) continue;
    // Cửa 3
    let tai;
    try { tai = await taiVaLocAnh(anhUrl); }
    catch (err) { ghiCanhBao({ muc: "nhe", nguon: "Đăng", viec: "Ảnh báo không qua lọc kỹ thuật", chiTiet: `${anhUrl}: ${err.message}` }); continue; }
    // Cửa 4
    const kiem = await kiemAnhBaoCoDung(tai.buffer, bai.tieuDe, tai.mime);
    if (kiem.laLogo || !kiem.dungNoiDung) {
      ghiCanhBao({ muc: "nhe", nguon: "Đăng", viec: "Ảnh báo không đúng nội dung", chiTiet: `${anhUrl}: ${kiem.lyDo}` });
      continue;
    }
    return { buffer: tai.buffer, nguon: new URL(url).hostname.replace(/^www\./, "") };
  }
  return null;
}

// ==================== CLIP ====================
async function dangClipBai(bai) {
  const spec = docTheChu(bai.theChu);
  if (spec.thieuNhan.length) {
    throw new Error(`Thẻ chữ thiếu nhãn ${spec.thieuNhan.join(", ")} — có thể đã bị sửa nhầm trên Notion.`);
  }
  if (!spec.cardTitle && spec.cardItems.length === 0) {
    throw new Error("Thẻ chữ rỗng — không dựng được clip.");
  }

  const { duongDan: anhNenPath, ten: tenAnhNen } = await chonAnhNen("clip", bai.pageId);
  console.log(`   -> Nền clip: ${tenAnhNen}, ${spec.cardItems.length} ý${spec.coGiongDoc ? ", có giọng đọc" : ""}`);

  let giongWav = null;
  let thoiLuong = uocThoiLuong(spec);
  if (spec.coGiongDoc && spec.kichBanGiongDoc) {
    try {
      giongWav = await taoGiongDoc(spec.kichBanGiongDoc);
      const tmp = "/tmp/_giong.wav";
      await writeFile(tmp, giongWav);
      const { thoiLuong: dl } = await import("./lib/media.mjs");
      const giay = await dl(tmp);
      thoiLuong = Math.max(thoiLuong, Math.min(20, Math.ceil(giay) + 1));
    } catch (err) {
      ghiCanhBao({ muc: "nhe", nguon: "Đăng", viec: "Không tạo được giọng đọc, clip chạy chữ thuần", chiTiet: err.message });
      giongWav = null;
    }
  }

  const { buffer, biCat, soMucBoBot } = await dungClip({
    anhNenPath,
    cardTitle: spec.cardTitle,
    cardItems: spec.cardItems,
    cardNote: spec.cardNote,
    nhanManh: spec.nhanManh,
    giongDocWav: giongWav,
    thoiLuongGiay: thoiLuong,
    nhomNhac: spec.nhanManh ? "thoi-su" : "chung",
    outputPath: "/tmp/_clip.mp4",
  });
  if (biCat) console.log(`   -> Thẻ chữ dài, đã cắt ${soMucBoBot} ý, thêm slide mời đọc caption`);

  const kq = await dangReels(bai.caption, buffer);
  return { ...kq, tenAnhNen };
}

// ==================== PHỤ TRỢ ====================
function dungLink(bai) {
  // Link đi qua đường chuyển tiếp để đếm được click — Facebook không đếm click
  // ở bình luận. Chưa cấu hình đường chuyển tiếp thì dùng link thẳng kèm UTM.
  const ma = String(bai.pageId).replace(/-/g, "").slice(0, 12);
  if (LINK_CHUYEN_TIEP) return `${LINK_CHUYEN_TIEP.replace(/\/$/, "")}/${ma}`;
  const u = new URL(LINK_QUIZ);
  u.searchParams.set("utm_source", "facebook");
  u.searchParams.set("utm_medium", "comment");
  u.searchParams.set("utm_content", ma);
  return u.toString();
}

async function congLuotDung(bai) {
  const ids = tachIds(bai.chatLieuNguon);
  if (ids.length === 0) return;
  try {
    const kho = await docTatCa(DS.khoChuDe);
    for (const r of kho) {
      if (!ids.includes(r.id)) continue;
      const hienTai = layNumber(r.properties[CL.soLanDaDung]);
      await capNhatTrang(r.id, { [CL.soLanDaDung]: propNumber(hienTai + 1) });
    }
  } catch (err) {
    ghiCanhBao({ muc: "nhe", nguon: "Đăng", viec: "Không cộng được lượt dùng chất liệu", chiTiet: err.message });
  }
}

function khungGanNhat(gio) {
  const phut = gio.getUTCHours() * 60 + gio.getUTCMinutes();
  let tot = KHUNG_GIO[0], lech = Infinity;
  for (const k of KHUNG_GIO) {
    const [h, m] = k.split(":").map(Number);
    const d = Math.abs(h * 60 + m - phut);
    if (d < lech) { lech = d; tot = k; }
  }
  return tot;
}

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
    trangThai: laySelect(p[C.trangThai]),
    caption: layText(p[C.caption]),
    theChu: layText(p[C.theChu]),
    chatLieuNguon: layText(p[C.chatLieuNguon]),
    batBuocDuyetTay: layText(p[C.goiYSua]).includes("duyệt tay"),
  };
}

chay("Đăng", main);
