// ============================================================================
// AGENT BÁO CÁO — chạy thứ 6 17:00, TRƯỚC agent Kế hoạch
//
// Hai việc:
//   1. Đo hiệu quả theo BỐN chiều (bản cũ chỉ đo một chiều: chất liệu)
//   2. Sinh bảng "Chỉ thị điều chỉnh" — thứ làm vòng kaizen NHÌN THẤY ĐƯỢC
//
// Chỉ thị là bảng máy đọc được, và agent Kế hoạch đọc đúng bảng đó. Mỗi dòng kế
// hoạch tuần sau sẽ có cột "Căn cứ" nói rõ nó được chọn vì cái gì. Trước đây
// toàn bộ ảnh hưởng của báo cáo lên tuần sau chỉ là MỘT con số, dùng để xê dịch
// nhẹ thứ tự xoay vòng chất liệu — nên Âu Dương không bao giờ thấy nó ở đâu.
// ============================================================================
import {
  DS, C, CL, TT, KHUNG_GIO, TUYEN, TAM_GOC_NHIN,
  NGUONG_MAU_TOI_THIEU, KHUNG_DO_NGAY, nowVietnam, isoDateVietnam, congNgay, NOTION_PARENT_PAGE_ID,
} from "./lib/cau-hinh.mjs";
import {
  docTatCa, capNhatTrang, taoTrang, taoTrangCoNoiDung,
  propTitle, propText, propSelect, propNumber, propDate,
  layTitle, layText, laySelect, layDate, tachIds,
} from "./lib/notion.mjs";
import { laySoLieuBai } from "./lib/facebook.mjs";
import { guiTin } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

async function main() {
  const homNay = nowVietnam();
  const tuNgay = isoDateVietnam(congNgay(homNay, -KHUNG_DO_NGAY));
  const tuan = isoDateVietnam(congNgay(homNay, -7));
  console.log(`Đo từ ${tuNgay} (khung quyết định ${KHUNG_DO_NGAY} ngày)`);

  console.log("1. Lấy bài đã đăng...");
  // 27/8: bảng đã gộp làm 1 — lọc rõ Trạng thái = "Đã đăng" để không phải đọc lẫn
  // các dòng đang chờ duyệt/chờ viết của tuần hiện tại (trước đây bảng Lưu trữ chỉ
  // chứa bài đã đăng nên không cần lọc, giờ phải lọc tay).
  const rows = await docTatCa(DS.luuTru, {
    filter: { and: [
      { property: C.ngayDang, date: { on_or_after: tuNgay } },
      { property: C.trangThai, select: { equals: TT.daDang } },
    ] },
  });
  const bai = rows.map(docDong).filter((b) => b.fbPostId);
  console.log(`   -> ${bai.length} bài có FB Post ID`);
  if (bai.length === 0) {
    await guiTin("📊 Chưa có bài nào để báo cáo trong khung đo. Kế hoạch tuần tới sẽ chạy theo tỷ trọng mặc định.");
    return;
  }

  console.log("2. Lấy số liệu từng bài...");
  for (const b of bai) {
    b.sl = await laySoLieuBai(b.fbPostId);
    // Lưu lại số liệu vào chính dòng đó, để lần sau không phải gọi lại Facebook.
    await capNhatTrang(b.pageId, {
      [C.reach]: propNumber(b.sl.reach),
      [C.tuongTac]: propNumber(b.sl.tuongTac),
    });
  }

  const trongTuan = bai.filter((b) => b.ngayDang >= tuan);
  console.log(`   -> ${trongTuan.length} bài trong 7 ngày, ${bai.length} bài trong ${KHUNG_DO_NGAY} ngày`);

  console.log("3. Gộp theo bốn chiều...");
  const chieu = {
    "Tuyến nội dung": gopTheo(bai, (b) => b.tuyen),
    "Góc nhìn": gopTheo(bai, (b) => b.gocNhin),
    "Khung giờ": gopTheo(bai, (b) => b.gioDang),
    "Định dạng": gopTheo(bai, (b) => b.dinhDang),
  };
  const chatLieu = gopTheoChatLieu(bai);

  console.log("4. Sinh chỉ thị điều chỉnh...");
  const chiThi = sinhChiThi(chieu, bai);
  console.log(`   -> ${chiThi.length} chỉ thị (chỉ tính chiều có mẫu >= ${NGUONG_MAU_TOI_THIEU} bài)`);

  console.log("5. Xoá chỉ thị tuần trước, ghi chỉ thị mới...");
  if (DS.chiThi) {
    const cu = await docTatCa(DS.chiThi);
    for (const r of cu) await capNhatTrang(r.id, { "Đã dùng": propSelect("Cũ") });
    for (const ct of chiThi) {
      await taoTrang({
        dataSourceId: DS.chiThi,
        properties: {
          "Giá trị": propTitle(ct.giaTri),
          "Chiều": propSelect(ct.chieu),
          "So với trung bình": propNumber(Math.round(ct.heSo * 100) / 100),
          "Mẫu": propNumber(ct.mau),
          "Hành động": propText(ct.hanhDong),
          "Tuần": propDate(isoDateVietnam(homNay)),
          "Đã dùng": propSelect("Mới"),
        },
      });
    }
  } else {
    ghiCanhBao({ muc: "vua", nguon: "Báo cáo", viec: "Chưa có bảng Chỉ thị điều chỉnh", chiTiet: "Đặt NOTION_DS_CHI_THI để vòng kaizen chạy được." });
  }

  console.log("6. Ghi điểm hiệu quả ngược về kho chủ đề...");
  let soCapNhat = 0;
  for (const [id, agg] of chatLieu.entries()) {
    if (agg.soBai < NGUONG_MAU_TOI_THIEU) continue; // dưới ngưỡng thì giữ trung tính
    try {
      await capNhatTrang(id, { [CL.diemHieuQua]: propNumber(Math.round(agg.reach / agg.soBai)) });
      soCapNhat++;
    } catch { /* chất liệu đã bị xoá */ }
  }
  console.log(`   -> ${soCapNhat} chất liệu đủ mẫu để chấm điểm`);

  console.log("7. Ghi trang báo cáo + gửi Telegram...");
  await taoTrangCoNoiDung({
    parentPageId: NOTION_PARENT_PAGE_ID,
    title: `Báo cáo hiệu quả — ${isoDateVietnam(congNgay(homNay, -7))} → ${isoDateVietnam(homNay)}`,
    blocks: dungBaoCao({ bai, trongTuan, chieu, chiThi }),
  });
  await guiTin(dungTinTelegram({ bai, trongTuan, chieu, chiThi, homNay }));
  console.log("Hoàn tất.");
}

// ==================== GỘP ====================
function gopTheo(bai, key) {
  const m = new Map();
  for (const b of bai) {
    const k = key(b) || "(không rõ)";
    if (!m.has(k)) m.set(k, { soBai: 0, reach: 0, tuongTac: 0 });
    const a = m.get(k);
    a.soBai++; a.reach += b.sl.reach; a.tuongTac += b.sl.tuongTac;
  }
  for (const a of m.values()) {
    a.reachTB = a.soBai ? a.reach / a.soBai : 0;
    a.tuongTacTB = a.soBai ? a.tuongTac / a.soBai : 0;
    // Điểm reach-first: reach cộng tương tác nhân 20 (một tương tác đáng giá
    // hơn nhiều một lượt xem lướt).
    a.diem = a.reachTB + a.tuongTacTB * 20;
  }
  return m;
}

function gopTheoChatLieu(bai) {
  const m = new Map();
  for (const b of bai) {
    for (const id of tachIds(b.chatLieuNguon)) {
      if (!m.has(id)) m.set(id, { soBai: 0, reach: 0 });
      const a = m.get(id);
      a.soBai++; a.reach += b.sl.reach;
    }
  }
  return m;
}

function sinhChiThi(chieu, bai) {
  const diemTB = bai.reduce((s, b) => s + b.sl.reach + b.sl.tuongTac * 20, 0) / (bai.length || 1);
  if (diemTB <= 0) return [];
  const kq = [];
  for (const [tenChieu, m] of Object.entries(chieu)) {
    for (const [giaTri, a] of m.entries()) {
      // PHANH 1: dưới ngưỡng mẫu thì không điều chỉnh. Vài tuần đầu gần như mọi
      // thứ sẽ dưới ngưỡng — đó là kết quả ĐÚNG, không phải lỗi.
      if (a.soBai < NGUONG_MAU_TOI_THIEU) continue;
      const heSo = a.diem / diemTB;
      if (heSo > 0.8 && heSo < 1.25) continue; // quanh mức trung bình thì để yên
      kq.push({
        chieu: tenChieu, giaTri, heSo, mau: a.soBai,
        hanhDong: dungHanhDong(tenChieu, giaTri, heSo),
      });
    }
  }
  return kq.sort((x, y) => y.heSo - x.heSo);
}

function dungHanhDong(chieu, giaTri, heSo) {
  const manh = heSo >= 1.25;
  if (chieu === "Tuyến nội dung") return manh ? `Tăng tỷ trọng (tối đa +30%)` : `Giảm tỷ trọng (tối đa -30%), không đưa về 0`;
  if (chieu === "Góc nhìn") return manh ? `Ưu tiên chọn góc này` : `Hạn chế chọn góc này`;
  if (chieu === "Khung giờ") return manh ? `Giữ nguyên loại bài ở khung này` : `Đổi sang ${giaTri === "07:00" ? "Clip" : "Clip"} thử một tuần`;
  if (chieu === "Định dạng") return manh ? `Tăng tỷ lệ ${giaTri}` : `Giảm tỷ lệ ${giaTri}`;
  return "";
}

// ==================== XUẤT ====================
function dungBaoCao({ bai, trongTuan, chieu, chiThi }) {
  const b = [];
  b.push({ type: "callout", icon: "📐", text: `Số liệu hiển thị là 7 ngày gần nhất. Nhưng MỌI điều chỉnh tỷ trọng đều quyết định dựa trên khung ${KHUNG_DO_NGAY} ngày — 5 bài mỗi mục tiêu một tuần là mẫu quá nhỏ, một bài viral đủ đảo ngược kết luận.` });
  b.push({ type: "callout", icon: "🔁", text: `Bảng "Chỉ thị điều chỉnh" đã được cập nhật. Agent Kế hoạch sáng mai sẽ đọc đúng bảng đó, và ghi lý do vào cột "Căn cứ" của từng dòng kế hoạch.` });

  const tong = (ds) => ds.reduce((s, x) => s + x.sl.reach, 0);
  b.push({ type: "heading_2", text: `Tuần này — ${trongTuan.length} bài, reach ${tong(trongTuan).toLocaleString("vi-VN")}` });
  b.push({ type: "paragraph", text: `Khung ${KHUNG_DO_NGAY} ngày: ${bai.length} bài, reach ${tong(bai).toLocaleString("vi-VN")}, tương tác ${bai.reduce((s, x) => s + x.sl.tuongTac, 0).toLocaleString("vi-VN")}.` });

  for (const [ten, m] of Object.entries(chieu)) {
    b.push({ type: "divider" });
    b.push({ type: "heading_2", text: `Theo ${ten}` });
    const ds = [...m.entries()].sort((x, y) => y[1].diem - x[1].diem);
    for (const [gt, a] of ds) {
      const du = a.soBai >= NGUONG_MAU_TOI_THIEU ? "" : " — chưa đủ dữ liệu, không điều chỉnh";
      b.push({ type: "bulleted_list_item", text: `${gt}: ${a.soBai} bài · reach TB ${Math.round(a.reachTB).toLocaleString("vi-VN")} · tương tác TB ${a.tuongTacTB.toFixed(1)}${du}` });
    }
  }

  b.push({ type: "divider" });
  b.push({ type: "heading_2", text: "Chỉ thị điều chỉnh cho tuần tới" });
  if (chiThi.length === 0) {
    b.push({ type: "paragraph", text: `Không có điều chỉnh nào — chưa chiều nào đạt tối thiểu ${NGUONG_MAU_TOI_THIEU} bài, hoặc tất cả đều quanh mức trung bình. Tuần tới chạy theo tỷ trọng mặc định.` });
  } else {
    for (const c of chiThi) {
      b.push({ type: "bulleted_list_item", text: `${c.chieu} "${c.giaTri}": ${c.heSo.toFixed(1)}× trung bình (mẫu ${c.mau} bài) → ${c.hanhDong}` });
    }
  }

  b.push({ type: "divider" });
  b.push({ type: "heading_2", text: "Top 5 bài tuần này" });
  [...trongTuan].sort((x, y) => y.sl.reach - x.sl.reach).slice(0, 5).forEach((r) =>
    b.push({ type: "bulleted_list_item", text: `${r.tieuDe} (${r.dinhDang}, ${r.tuyen}) — reach ${r.sl.reach.toLocaleString("vi-VN")}, tương tác ${r.sl.tuongTac}` })
  );
  return b;
}

function dungTinTelegram({ bai, trongTuan, chieu, chiThi, homNay }) {
  const reachTuan = trongTuan.reduce((s, x) => s + x.sl.reach, 0);
  const tot = chiThi.filter((c) => c.heSo >= 1.25).slice(0, 3);
  const yeu = chiThi.filter((c) => c.heSo < 0.8).slice(0, 3);
  const d = [
    `📊 <b>TUẦN VỪA RỒI</b>`,
    `Reach ${reachTuan.toLocaleString("vi-VN")} · ${trongTuan.length} bài lên sóng`,
    "",
  ];
  if (tot.length) d.push(`✅ Chạy tốt: ${tot.map((c) => `${c.giaTri} ${c.heSo.toFixed(1)}×`).join(" · ")}`);
  if (yeu.length) d.push(`⚠️ Chạy yếu: ${yeu.map((c) => `${c.giaTri} ${c.heSo.toFixed(1)}×`).join(" · ")}`);
  if (!tot.length && !yeu.length) d.push(`<i>Chưa đủ dữ liệu để kết luận (cần tối thiểu ${NGUONG_MAU_TOI_THIEU} bài mỗi chiều). Tuần tới chạy theo tỷ trọng mặc định.</i>`);
  d.push("", `🎯 <b>Mục tiêu tuần tới của chị là gì?</b>`, `Vào bảng "Cấu hình nội dung tuần" chọn 1 giá trị ở cột <b>Mục tiêu tuần</b> (Tăng tiếp cận / Tăng tương tác / Tăng click vào link / Tăng tin nhắn / Bán hàng). Không chọn thì 08:00 sáng mai Kế hoạch chạy tỷ trọng mặc định.`);
  return d.join("\n");
}

function docDong(r) {
  const p = r.properties;
  return {
    pageId: r.id,
    tieuDe: layTitle(p[C.tieuDe]),
    ngayDang: layDate(p[C.ngayDang]),
    gioDang: laySelect(p[C.gioDang]),
    dinhDang: laySelect(p[C.dinhDang]) || laySelect(p["Loại"]),
    tuyen: laySelect(p[C.tuyen]) || laySelect(p["Loại chất liệu chính"]),
    gocNhin: laySelect(p[C.gocNhin]),
    chatLieuNguon: layText(p[C.chatLieuNguon]),
    fbPostId: layText(p[C.fbPostId]),
  };
}

chay("Báo cáo", main);
