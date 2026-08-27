// ============================================================================
// CẤU HÌNH DÙNG CHUNG — mọi hằng số, tên cột Notion, và ID đều nằm ở đây.
// Sửa một chỗ, cả hệ thống theo. Không hardcode tên cột ở bất kỳ file nào khác.
// ============================================================================

export function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Thiếu biến môi trường bắt buộc: ${name}`);
    process.exit(1);
  }
  return v;
}

export function optionalEnv(name, fallback) {
  return process.env[name] || fallback;
}

// Chạy thử khô: chạy hết luồng, in ra màn hình, KHÔNG gọi Facebook, KHÔNG ghi Notion.
export const DRY_RUN = optionalEnv("DRY_RUN", "") === "1";

// ==================== ID CÁC BẢNG NOTION ====================
// Đặt qua secret cùng tên để đổi mà không phải sửa code.
// Đây là ID THẬT của các bảng đã dựng ngày 19/8. Đặt secret cùng tên để đổi mà
// không phải sửa code — nhưng không đặt thì hệ thống vẫn chạy đúng.
export const DS = {
  khoChuDe:    optionalEnv("NOTION_DS_KHO_CHU_DE",    "3b857548-0c6a-8049-a4ad-000bb01239c3"), // 0 · Kho chủ đề
  noiDung:     optionalEnv("NOTION_DS_NOI_DUNG",      "c2c3fd4d-3233-4ea7-b645-28321ba412f3"), // Nội dung — bảng DUY NHẤT của cả luồng đăng bài
  khoTieuDe:   optionalEnv("NOTION_DS_KHO_TIEU_DE",   "efc2ced8-b90b-4118-9608-1ac3c9564d6c"), // Kho tiêu đề để dành
  chiThi:      optionalEnv("NOTION_DS_CHI_THI",       "a2dad390-97d5-4bbd-84b5-f38973e9ea1a"), // Chỉ thị điều chỉnh
  goiYSua:     optionalEnv("NOTION_DS_GOI_Y_SUA",     "d81cc78d-01ba-447e-9c47-fd61e9e3189d"), // Gợi ý sửa
  cauHinhTuan: optionalEnv("NOTION_DS_CAU_HINH_TUAN", "2d68bf09-2a11-4955-8f67-8b5b482270a4"),
  // ----- Kho thần số học cho tuyến marketing (nguồn tra cứu, KHÔNG phải nguồn chủ đề) -----
  // 26/8: đổi nguồn chính sang kho MỚI "Career Map for Teen" theo yêu cầu Âu Dương.
  // tshMaster = kho mới (40 mục, viết sẵn giọng 15-22 tuổi) — dùng TRƯỚC.
  // tshDuPhong = thư viện GEIN gốc (228 mục, nguyên văn) — dùng khi kho mới xoay hết
  // vòng trong tuần, để 3 tuyến TUYEN_DUNG_TSH không lặp bài quá nhanh.
  // Xem claude/doi-nguon-tsh-sang-kho-career-map-for-teen.md trong project để biết lý do.
  tshMaster:  optionalEnv("NOTION_DS_TSH_MASTER",  "3859ee9a-8167-4a0c-b3d2-adff6c0c8344"), // Kho chất liệu — Career Map for Teen — 40 mục
  tshDuPhong: optionalEnv("NOTION_DS_TSH_DU_PHONG", "9c3f49fb-4690-45bf-a8e6-ecb6b6389361"), // Thư viện Thần số học GEIN — Bản đồ thành công — 228 mục, dự phòng
  tshChiSo:   optionalEnv("NOTION_DS_TSH_CHI_SO",  "3c357548-0c6a-8051-915d-000b3508bc76"), // He_Thong_21_Chi_So_MFS — 21 định nghĩa + cách tính
  tshYNghia:  optionalEnv("NOTION_DS_TSH_Y_NGHIA", "3c357548-0c6a-80b1-84ce-000bc0cae1ab"), // ý nghĩa chung các con số — 13 dòng, đủ 4 trụ + năng lượng +/-/++
  tshNguyenVan: optionalEnv("NOTION_DS_TSH_NGUYEN_VAN", "22a9af42-8a2d-4f4b-a5d4-f0c0739c4c3a"), // 0b · 115 mục nguyên văn (chỉ tra khi cần bài dài)
};

// 27/8: gộp 4 bảng cũ (Kế hoạch tuần · Chờ viết nội dung · Nội dung tuần này ·
// Lưu trữ đã đăng) thành DUY NHẤT bảng "Nội dung". Một dòng đi từ đầu tới cuối
// chỉ bằng đổi cột Trạng thái — không còn di chuyển bảng (chuyenTrang) giữa các
// giai đoạn nữa. Giữ ba tên cũ làm bí danh trỏ về cùng một bảng, để không phải
// sửa lại từng chỗ gọi DS.keHoachTuan / DS.choViet / DS.luuTru trong code.
// Đặt SAU cùng, đè lên mọi giá trị secret cũ (NOTION_DS_KE_HOACH_TUAN,
// NOTION_DS_CHO_VIET, NOTION_DS_LUU_TRU) nếu chúng còn sót trong GitHub Secrets —
// những secret đó giờ không còn tác dụng, xoá lúc nào tiện cũng được.
DS.keHoachTuan = DS.noiDung;
DS.choViet = DS.noiDung;
DS.luuTru = DS.noiDung;

export const NOTION_PARENT_PAGE_ID = optionalEnv(
  "NOTION_PARENT_PAGE_ID",
  "379575480c6a8068a2e3e77b648938c9"
);

// ==================== TÊN CỘT ====================
// Bốn bảng Kế hoạch → Chờ viết → Nội dung → Lưu trữ dùng CHUNG bộ cột này.
// Notion chỉ giữ lại cột nào tồn tại ở bảng đích khi chuyển trang, nên tên
// phải giống hệt nhau ở cả bốn bảng — đây là chỗ dễ mất dữ liệu nhất.
export const C = {
  tieuDe: "Tiêu đề",
  ngayDang: "Ngày đăng",
  gioDang: "Giờ đăng",
  dinhDang: "Định dạng",
  tuyen: "Tuyến nội dung",
  gocNhin: "Góc nhìn",
  chatLieuNguon: "Chất liệu nguồn",
  canCu: "Căn cứ",
  trangThai: "Trạng thái",
  caption: "Caption",
  theChu: "Thẻ chữ Clip",
  goiYSua: "Gợi ý sửa",
  soVongVietLai: "Số vòng viết lại",
  anhDaDung: "Ảnh nền đã dùng",
  linkBai: "Link bài đăng",
  fbPostId: "FB Post ID",
  reach: "Reach",
  tuongTac: "Tương tác",
  clickQuiz: "Click quiz",
};

// Cột của bảng Kho chủ đề (ngân hàng chất liệu)
export const CL = {
  chuDe: "Chủ đề / Câu chuyện",
  ngoNhan: "Ngộ nhận phổ biến của cha mẹ",
  suThat: "Sự thật / Cơ chế thật",
  gocNhinMoi: "Góc nhìn mới gợi ra",
  chatLieuThat: "Chất liệu thật dùng",
  loaiChatLieu: "Loại chất liệu",
  nguonChatLieu: "Nguồn chất liệu",
  nguonThamKhao: "Nguồn tham khảo",
  ngay: "Ngày",                        // ngày của chất liệu — mốc tính hạn 90 ngày
  mucTieuPhuHop: "Mục tiêu phù hợp",
  soLanDaDung: "Số lần đã dùng",
  diemHieuQua: "Điểm hiệu quả",
  trangThai: "Trạng thái",
  hanDung: "Hạn dùng",
};

// ==================== VÒNG ĐỜI TRẠNG THÁI ====================
export const TT = {
  choDuyetChuDe: "Chờ duyệt chủ đề",
  daDuyetChuDe: "Đã duyệt chủ đề",
  choViet: "Chờ viết",
  choDuyetNoiDung: "Chờ duyệt nội dung",
  choVietLai: "Chờ viết lại",
  daDuyet: "Đã duyệt",
  dangDang: "Đang đăng",
  daDang: "Đã đăng",
  bo: "Bỏ",
  loi: "Lỗi – cần xem",
};

// ==================== BẢY TUYẾN NỘI DUNG ====================
// ĐỌC KỸ CHỖ NÀY — 21/8 đã tách hẳn hai khái niệm từng bị gọi chung là "mục tiêu":
//
//   TUYẾN NỘI DUNG (dưới đây, 7 tuyến) = bài này thuộc dòng nội dung nào.
//     Máy tự gán cho từng bài. Âu Dương KHÔNG phải phân loại tay.
//
//   MỤC TIÊU TUẦN (MUC_TIEU_TUAN bên dưới) = tuần này Page muốn đạt cái gì.
//     Âu Dương chọn 1 lần/tuần ở bảng "Cấu hình nội dung tuần".
//     Nó KHÔNG gán vào bài nào cả — nó xô lệch tỷ trọng giữa 7 tuyến.
//
// `khoi` phải khớp đúng tên khối trong scripts/writing-style.md — đừng đổi.
// Tỷ trọng mặc định cộng lại đúng 35 bài/tuần.
// Cập nhật 25/8: bỏ hẳn nguoiDoc "mẹ" / "cả hai" — một tệp đọc duy nhất là con, khớp writing-style.md.
//
// Cập nhật 27/8/2026 (chốt kế hoạch 30 ngày tháng 9): Clip giờ CHỈ còn ở tuyến 1,
// cố định 14/tuần — xem CLIP_TUYEN1_MOI_TUAN bên dưới, không đọc field `clip` ở
// các tuyến khác nữa (giữ = 0 cho rõ, không xoá field để code cũ còn đọc không lỗi).
// `baiViet` dưới đây là tỷ trọng MẶC ĐỊNH, chỉ dùng khi tuần đang lên kế hoạch KHÔNG
// rơi vào một trong 4 đợt tháng 9 (xem DOT_THANG_9) — khi rơi vào đợt, ke-hoach.mjs
// dùng thẳng bảng baiViet của đợt đó, bỏ qua các số dưới đây.
// Xem claude/ke-hoach-30-ngay-tofu-mofu-bofu-thang-9.md trong project.
export const TUYEN = [
  { id: 1, ten: "Nhận diện bản thân", khoi: "MỤC TIÊU 1", nguoiDoc: "con", clip: 14, baiViet: 9 },
  { id: 2, ten: "Giải mã bố mẹ", khoi: "MỤC TIÊU 2", nguoiDoc: "con", clip: 0, baiViet: 3 },
  { id: 3, ten: "Dẫn tới test", khoi: "MỤC TIÊU 3", nguoiDoc: "con", clip: 0, baiViet: 2 },
  { id: 4, ten: "Đào tạo thị trường", khoi: "MỤC TIÊU 4", nguoiDoc: "con", clip: 0, baiViet: 3 },
  { id: 5, ten: "Thực trạng & phân tích", khoi: "MỤC TIÊU 5", nguoiDoc: "con", clip: 0, baiViet: 3 },
  { id: 6, ten: "Bằng chứng & uy tín", khoi: "MỤC TIÊU 6", nguoiDoc: "con", clip: 0, baiViet: 1 },
  { id: 7, ten: "Mời mua", khoi: "MỤC TIÊU 7", nguoiDoc: "con", clip: 0, baiViet: 0 },
];

// ==================== MỤC TIÊU TUẦN ====================
// Âu Dương chọn 1 giá trị ở cột "Mục tiêu tuần" (bảng Cấu hình nội dung tuần).
//
// HAI TẦNG CTA — đừng trộn:
//   Tầng CHUYỂN ĐỔI: chỉ có ĐÚNG HAI đích, cả hai đều ở landing page —
//     làm bài test, hoặc mua hàng. Tự động hoá đã dựng sẵn ở đó. TUYỆT ĐỐI
//     không đẻ thêm hành động chuyển đổi nào khác (nhắn tin Page, điền form
//     riêng, comment ngày sinh). Mỗi hành động mới là một nhánh phải tự vận hành tay.
//   Tầng TƯƠNG TÁC: thay đổi theo mục tiêu tuần — tag bạn, chia sẻ, bình luận.
//     Đây mới là chỗ mục tiêu tuần có tiếng nói.
//
// Số dưới đây là cộng/trừ số bài của từng tuyến so với tỷ trọng mặc định.
// Tổng mỗi dòng bằng 0 nên vẫn ra đúng tổng Bài viết/tuần (21, từ 27/8 — Clip không
// còn nằm trong tính toán này). Sàn của từng tuyến là 0 (đổi từ sàn 1 ngày 27/8):
// tuyến "Mời mua" phải được phép về hẳn 0 ngoài tuần bán hàng, xem tinhTyTrongBaiViet
// trong ke-hoach.mjs. Để trống = chạy tỷ trọng mặc định.
export const MUC_TIEU_TUAN = {
  "Tăng tiếp cận": {
    "Nhận diện bản thân": +3, "Thực trạng & phân tích": +1,
    "Dẫn tới test": -2, "Đào tạo thị trường": -1, "Bằng chứng & uy tín": -1,
  },
  "Tăng tương tác": {
    "Giải mã bố mẹ": +4, "Nhận diện bản thân": +1,
    "Đào tạo thị trường": -2, "Thực trạng & phân tích": -2, "Bằng chứng & uy tín": -1,
  },
  "Tăng làm test": {
    "Dẫn tới test": +5,
    "Nhận diện bản thân": -2, "Đào tạo thị trường": -2, "Thực trạng & phân tích": -1,
  },
  "Bán hàng": {
    "Mời mua": +4, "Bằng chứng & uy tín": +2, "Dẫn tới test": +2,
    "Nhận diện bản thân": -4, "Đào tạo thị trường": -2, "Thực trạng & phân tích": -2,
  },
};

// ==================== ĐỢT THÁNG 9/2026 — kế hoạch 30 ngày, chốt 27/8/2026 ====================
// Xem claude/ke-hoach-30-ngay-tofu-mofu-bofu-thang-9.md trong project để biết đầy đủ lý do.
//
// CẬP NHẬT 27/8/2026 (tối): Âu Dương yêu cầu đẩy sớm 1 tuần — không chờ tới 6/9.
// Toàn bộ 4 đợt dời lên sớm 7 ngày so với bản chốt sáng nay. Lợi ích phụ: Đợt 1 giờ
// khớp đúng "Mục tiêu tuần" sẽ chốt vào thứ 6 MAI (28/8) — không còn tuần trống
// 30/8–5/9 nằm ngoài phạm vi kế hoạch như bản cũ. Đợt 4 cũng không còn lấn sang
// tháng 10 — kết thúc gọn trong tháng 9 (26/9).
//
// Khi tuần đang lên kế hoạch (Chủ nhật → Thứ Bảy) rơi đúng vào một đợt dưới đây,
// ke-hoach.mjs lấy THẲNG bảng "baiViet" của đợt đó để phân bổ 21 Bài viết/tuần,
// KHÔNG suy ra từ MUC_TIEU_TUAN nữa — vì đợt 1 và 2 cùng chọn "Tăng tiếp cận" nhưng
// khối lượng khác nhau (ramp giảm dần ToFu, tăng dần MoFu/BoFu qua từng tuần), thứ
// mà cơ chế MUC_TIEU_TUAN (delta cố định theo 1 trong 4 lựa chọn) không diễn tả được.
// Mỗi bảng baiViet CỘNG LẠI ĐÚNG 21 — nếu sửa số thì phải giữ tổng này.
//
// Hết đợt 4 (qua 26/9/2026) thì bảng này không còn khớp tuần nào — hệ thống tự rơi
// về tính theo MUC_TIEU_TUAN như cũ (xem tinhTyTrongBaiViet trong ke-hoach.mjs),
// không cần xoá tay ở đây.
export const DOT_THANG_9 = [
  {
    dot: 1, tuBatDau: "2026-08-30", denHet: "2026-09-05", mucTieuTuanDuKien: "Tăng tiếp cận",
    baiViet: {
      "Nhận diện bản thân": 9, "Đào tạo thị trường": 3, "Thực trạng & phân tích": 3,
      "Giải mã bố mẹ": 3, "Bằng chứng & uy tín": 1, "Dẫn tới test": 2, "Mời mua": 0,
    },
  },
  {
    dot: 2, tuBatDau: "2026-09-06", denHet: "2026-09-12", mucTieuTuanDuKien: "Tăng tiếp cận",
    baiViet: {
      "Nhận diện bản thân": 6, "Đào tạo thị trường": 2, "Thực trạng & phân tích": 3,
      "Giải mã bố mẹ": 4, "Bằng chứng & uy tín": 2, "Dẫn tới test": 4, "Mời mua": 0,
    },
  },
  {
    dot: 3, tuBatDau: "2026-09-13", denHet: "2026-09-19", mucTieuTuanDuKien: "Tăng làm test",
    baiViet: {
      "Nhận diện bản thân": 4, "Đào tạo thị trường": 2, "Thực trạng & phân tích": 2,
      "Giải mã bố mẹ": 4, "Bằng chứng & uy tín": 3, "Dẫn tới test": 6, "Mời mua": 0,
    },
  },
  {
    dot: 4, tuBatDau: "2026-09-20", denHet: "2026-09-26", mucTieuTuanDuKien: "Bán hàng",
    baiViet: {
      "Nhận diện bản thân": 3, "Đào tạo thị trường": 1, "Thực trạng & phân tích": 1,
      "Giải mã bố mẹ": 4, "Bằng chứng & uy tín": 3, "Dẫn tới test": 6, "Mời mua": 3,
    },
  },
];

export function timDotThang9(ngayIso) {
  return DOT_THANG_9.find((d) => ngayIso >= d.tuBatDau && ngayIso <= d.denHet) || null;
}

// Clip CHỈ còn ở tuyến 1·Nhận diện bản thân, cố định 14/tuần suốt cả 4 đợt — không
// đổi theo Mục tiêu tuần hay theo đợt. Chốt 27/8/2026.
export const CLIP_TUYEN1_MOI_TUAN = 14;

// ==================== KHUNG BÀI VIẾT DÀI — tuyến "không bán" (1, 2, 4, 6) ====================
// Chốt 27/8/2026. Ưu tiên 60%, phụ 40% — tính theo tổng số bài trong đợt, không ép
// từng bài. chonKhungBaiDai() trong ke-hoach.mjs xoay theo tỷ lệ này bằng bộ đếm mỗi
// tuyến (giống cách demGocNhin đang xoay 8 góc nhìn), KHÔNG để mỗi bài tự chọn ngẫu
// nhiên — một bài do một lệnh Gemini độc lập viết, không có ký ức về các bài khác
// trong tuần, nên "cứ 60/40 mà chọn" ở tầng prompt sẽ trôi dần, không hội tụ về
// đúng tỷ lệ (cùng bài học đã sửa ở LỖI A-23 với góc nhìn).
export const KHUNG_BAI_DAI = {
  "Nhận diện bản thân": { uuTien: "4MAT", phu: "Myth vs Fact" },
  "Giải mã bố mẹ": { uuTien: "Problem – Cause – Solution", phu: "Myth vs Fact" },
  "Đào tạo thị trường": { uuTien: "4MAT", phu: "Before – After – Process" },
  "Bằng chứng & uy tín": { uuTien: "Before – After – Process", phu: "Myth vs Fact" },
};
export const TY_LE_KHUNG_UU_TIEN = 0.6;

// Mô tả từng khung — dùng để ghép câu hướng dẫn trong prompt viết caption.
export const MO_TA_KHUNG = {
  "4MAT": "Why (tại sao cần quan tâm?) → What (bản chất là gì?) → How (cách làm từng bước?) → What If (nếu áp dụng thì kết quả ra sao?)",
  "Myth vs Fact": "Lầm tưởng phổ biến → tại sao sai → sự thật + hướng đúng",
  "Problem – Cause – Solution": "Triệu chứng → nguyên nhân gốc rễ → giải pháp",
  "Before – After – Process": "Hiện trạng cũ → kết quả mới → quy trình đã làm để đạt được",
  BAB: "Before (hiện trạng) → After (kết quả mong muốn) → Bridge (cách bắc cầu — dừng nhẹ ở Bridge, chưa thúc mạnh)",
  QUEST: "Qualify → Understand → Educate → Stimulate → Transition",
  AIDA: "Attention → Interest → Desire → Action",
  PASTOR: "Problem → Amplify → Story → Transformation → Offer → Response",
  FAB: "Features → Advantages → Benefits",
  PAS: "Problem → Agitate → Solve",
  ACCA: "Awareness → Comprehension → Conviction → Action",
};

// Tuyến "Dẫn tới test" đổi khung theo đợt (mục 5.3 kế hoạch) — càng về sau càng thúc
// hành động. Đợt 2 và 3 cùng dùng QUEST nhưng đợt 2 CHỈ dừng ở bước Educate (chưa
// Stimulate/Transition) — đây là chỉ dẫn cho người viết, không phải đổi khung.
export const KHUNG_DAN_TOI_TEST_THEO_DOT = {
  1: { khung: "BAB", ghiChu: "dừng nhẹ ở Bridge — vai trò phụ, đợt đầu chưa thúc test" },
  2: { khung: "QUEST", ghiChu: "chỉ dừng ở bước Educate — đào tạo nhận thức, CHƯA sang Stimulate/Transition" },
  3: { khung: "QUEST", ghiChu: "đi đủ cả 5 bước — đợt đỉnh, đẩy tới hành động làm test" },
  4: { khung: "AIDA", ghiChu: "đi đủ cả 4 bước — chạy song song tuyến Mời mua, cần mạnh nhất" },
};
// Không rơi vào đợt nào (ngoài khung tháng 9) thì dùng mặc định này.
export const KHUNG_DAN_TOI_TEST_MAC_DINH = { khung: "QUEST", ghiChu: "dừng ở Educate — mặc định an toàn ngoài khung 4 đợt tháng 9" };

// Tuyến "Mời mua" — CHỈ chạy ở đợt 4, đúng 3 bài, MỖI KHUNG ĐÚNG 1 BÀI, xoay theo
// đúng thứ tự này trong tuần (bài đầu tuần = PASTOR, giữa tuần = FAB, cuối tuần = PAS).
export const KHUNG_MOI_MUA_DOT_4 = ["PASTOR", "FAB", "PAS"];

// ==================== RANH GIỚI "NỘI DUNG NGƯỢC" (chỉnh sửa 27/8/2026) ====================
// Làm rõ thêm ranh giới cứng gốc 18/8 ("không có con số xấu") — KHÔNG thay thế.
// Áp dụng cho TOÀN BỘ nội dung hệ thống, không riêng Clip. Đã ghi vào Notion trang
// "🎯 CHỐT PHƯƠNG ÁN NỘI DUNG — 18/8/2026" (mục bổ sung cuối trang) và
// claude/ke-hoach-30-ngay-tofu-mofu-bofu-thang-9.md mục 2 + mục 10.
export const RANH_GIOI_NOI_DUNG_NGUOC = `Chỉ số/con số không bao giờ là xấu — nguyên tắc gốc giữ nguyên. Nhưng người mang chỉ số đó, trong đời sống thật, có thể có phản ứng, nỗi sợ, hoặc điều không phù hợp thật sự — được phép nói thẳng, miễn giữ đủ 3 điều:
1. Gắn với hành vi/năng lượng đang chạy ở chế độ nào (NGƯỢC/QUÁ), không gắn nhãn cố định lên con người.
2. Không đạo đức hoá (không nói "xấu", "sai", "kém cỏi" — chỉ mô tả một chế độ năng lượng đang chạy).
3. Luôn có đường mở — chỉ ra chế độ này có thể chuyển về CHUẨN, không đóng khung là số phận cố định.`;

// ==================== CẤU TRÚC CLIP MỚI — Reels 3 trang, 3 giây/trang (chốt 27/8/2026) ====================
// CẬP NHẬT 27/8/2026 (cuối ngày): scripts/lib/media.mjs (hàm dungClip) ĐÃ được viết
// lại đúng mô hình 3 trang dưới đây (commit "Clip: mô hình 3 trang, nền video Canva,
// bỏ ảnh tĩnh" + "Clip: cố định câu CTA Follow", đã push GitHub). CLIP_GIAY_MIN/MAX
// bên dưới giờ là code chết, giữ lại chỉ để không phải sửa chỗ đọc biến ở nơi khác —
// KHÔNG dùng trong dungClip nữa. Video thật đã chạy đúng 9 giây/3 trang, NHƯNG tính
// tới thời điểm ghi chú này, chưa có lượt chạy "Hàng ngày — Đăng bài đã duyệt" nào
// thực thi trên commit này — cần theo dõi khung giờ đăng kế tiếp để xác nhận chạy ổn
// ngoài thực tế trước khi coi là xong hẳn.
export const SO_SLIDE_CLIP = 3;
export const GIAY_MOI_SLIDE_CLIP = 3;
export const AN_GIONG_DOC_CLIP = true; // bỏ hoàn toàn giọng đọc cho Clip — không còn "voice-over" nào nữa

// Quy cách trang 2 (nội dung), khung thiết kế 1080×1920.
export const CLIP_TRANG2_QUY_CACH = {
  soDongToiThieu: 10, soDongToiDa: 14,
  coChuToiThieuPt: 24, coChuToiDaPt: 28,
  safeZoneTyLe: 0.175, // 15–20%, lấy giữa
};

// Công thức hook trang 1 (chốt 27/8): [Số đếm cụ thể] + [Chủ đề nhạy cảm/cá nhân hoá]
// của [nhóm phân loại quen thuộc]. Ví dụ: "9 TẬT XẤU của các con số thần số học".
export const HOOK_CLIP_CONG_THUC = "[Số đếm cụ thể] + [Chủ đề nhạy cảm/cá nhân hoá] của [nhóm phân loại quen thuộc]";

// CTA trang 3 theo từng trường hợp — KHÔNG BAO GIỜ mời test/mua ở Clip.
export const CTA_CLIP_THEO_TRUONG_HOP = {
  don: "2 tầng: mời Follow trang (luôn có) + \"liên hệ Admin đặt lịch luận bài\" (định kỳ, không phải mọi clip)",
  giuaChuoi: "mời theo dõi phần tiếp theo",
  cuoiChuoi: "như clip đơn",
};

// ==================== NGUỒN CHẤT LIỆU CHO TỪNG TUYẾN ====================
// Kho chủ đề chỉ có ~62 góc nhìn marketing, mà một tuần ngốn 35 bài × 2 chất liệu.
// Chạy 2 tuần là lặp lại toàn bộ. Kho thần số học (tshMaster + tshDuPhong, xem DS
// phía trên) gánh phần lớn tuyến nói về con người — agent viết lại theo văn phong
// và mục tiêu tuần, KHÔNG chép nguyên.
//
// Tuyến không có tên ở đây vẫn lấy từ Kho chủ đề như cũ: "Thực trạng & phân tích"
// và "Bằng chứng & uy tín" cần tin thời sự và số liệu thật, thần số học không thay được.
export const TUYEN_DUNG_TSH = [
  "Nhận diện bản thân",
  "Giải mã bố mẹ",
  "Dẫn tới test",
];

// CHỈ BỐN CHỈ SỐ MÀ BÀI TEST MIỄN PHÍ TRẢ VỀ.
// Chốt 21/8: nội dung thần số học phải bám đúng cái người đọc vừa nhận được ở test,
// không nói lan sang 20 chỉ số khác (Chặng đỉnh cao, Thách thức, Nhân cách,
// Tháng/Ngày cá nhân...). Bài nói về thứ họ không có trong tay là bài lạc phễu.
// Muốn mở rộng sau này thì thêm tên vào đây, không phải sửa code.
export const TSH_CHI_SO_DUNG_DUOC = [
  "Đường đời",   // 33 mục
  "Sứ mệnh",     // 23 mục
  "Linh hồn",    // 13 mục
  "Ngày sinh",   // 11 mục
];

// KHÔNG CÒN ÁP DỤNG từ 26/8: cả kho mới (tshMaster) lẫn kho dự phòng (tshDuPhong)
// đều không có cột "Chương" — đây là dấu vết của Master DB cũ (398 mục) đã bị thay.
// Giữ lại phòng khi có nguồn khác dùng lại cấu trúc Chương/Module.
export const TSH_CHUONG_DUNG_DUOC = [
  "Chương 1: Tổng quan",
  "Chương 2: Định nghĩa chỉ số",
  "Chương 3: Phân tích Đường đời",
  "Chương 4: Phân tích các số",
  "Chương 5: Bộ số",
];

// Trần ký tự nhét vào cột "Chất liệu nguồn" (Notion chặn 2.000 ký tự/ô).
export const TRAN_CHAT_LIEU = { chinh: 1100, phu: 500 };

// Góc nhìn nào KHÔNG được ghép với chất liệu thần số học.
//
// Tám góc nhìn được thiết kế cho chất liệu thị trường lao động. Ép vào MỘT con số
// thì ra câu vô nghĩa — kế hoạch 23/8 đẻ ra "So sánh góc nhìn định hướng tương lai
// giữa các thế hệ qua chỉ số 22". Một chỉ số thì lấy gì mà so sánh thế hệ.
//
//   Số liệu       -> bịa thống kê. Thần số học không có số liệu.
//   So sánh thế hệ -> một con số không có "thời bố mẹ" để đối chiếu.
//   Hậu quả       -> chiếu "3 năm nữa ra sao" từ con số là đoán vận mệnh, đã bị cấm.
//
// Năm góc còn lại đủ dùng: Cơ chế · Câu chuyện · Hành động · Từ phía con · Phản biện.
export const GOC_NHIN_CAM_VOI_TSH = ["Số liệu", "So sánh thế hệ", "Hậu quả"];

// BỐN KIỂU CLIP THẦN SỐ HỌC — xoay vòng, mỗi clip nhận đúng một kiểu.
// Clip là để kéo reach, không phải để giảng bài.
export const KIEU_CLIP_TSH = [
  { ten: "Nhận mặt",     mota: "Nêu 3 dấu hiệu để người xem tự nhận ra mình thuộc nhóm số này", vd: "3 dấu hiệu cho thấy bạn là Đường đời 8" },
  { ten: "Nghề hợp",     mota: "Nói thẳng nhóm số này hợp làm nghề gì",                          vd: "Sinh ngày 4 thì hợp nghề gì?" },
  { ten: "Điểm mạnh ẩn", mota: "Chỉ ra thế mạnh mà chính người đó thường không nhận ra",         vd: "Thế mạnh mà Linh hồn 6 thường không biết mình có" },
  { ten: "Hiểu lầm",     mota: "Lật lại một điều người ta hay hiểu sai về nhóm số này",          vd: "Đường đời 5 hay bị nói là ham chơi — thật ra không phải" },
];

// Chỉ số KHÔNG phải tính: người đọc nhìn là biết ngay.
// Ngày sinh thì ai cũng biết mình sinh ngày mấy — viết thẳng theo ngày, chia mỗi
// clip 10 ngày sinh (1-10, 11-20, 21-31) cho đủ tháng.
export const TSH_KHONG_CAN_TINH = ["Ngày sinh"];

export const TAM_GOC_NHIN = [
  "Số liệu", "Cơ chế", "Hậu quả", "Phản biện",
  "Câu chuyện", "Hành động", "So sánh thế hệ", "Từ phía con",
];

// ==================== LỊCH ĐĂNG ====================
// PHẢI khớp đúng cron trong .github/workflows/hang-ngay-dang.yml
export const KHUNG_GIO = ["07:00", "11:30", "17:00", "20:00", "21:30"];
export const SO_BAI_MOI_NGAY = KHUNG_GIO.length;

// ==================== NGÂN SÁCH TOKEN ====================
// CẢNH BÁO: trần này KHÔNG phải "độ dài bài viết". Gemini 3 là model biết suy nghĩ,
// và phần suy nghĩ bị trừ thẳng vào cùng một trần. Bài dài 400 token nhưng model
// nghĩ 2.000 token thì phải đặt trần trên 2.400, không thì nhận về chuỗi rỗng.
//
// Bộ số cũ (tieuDe: 800, kiemAnh: 300) là nguyên nhân lần chạy Kế hoạch 19/8 tạo 0
// dòng mà job vẫn báo xanh. Đã nhân lên và neo theo phần suy nghĩ, không theo độ dài
// đầu ra. Token dư rẻ hơn một lần chạy hỏng rất nhiều.
export const NGAN_SACH_TOKEN = {
  tieuDe: 4000,          // 5 tiêu đề của 1 ngày — đầu ra ~200 token, còn lại là phần nghĩ
  captionBaiViet: 6000,
  captionClip: 3000,     // 21/8: hạ từ 5000. Caption clip mặc định chỉ 80-150 chữ —
                         // nội dung chính nằm ở thẻ chữ, caption không kể lại clip.
  theChu: 4000,          // rút thẻ chữ từ caption đã viết
  loiDoc: 3000,
  kiemDuyet: 6000,       // gộp lô 5 bài 1 lệnh — nghĩ nhiều nhất trong cả hệ thống
  timChatLieu: 8000,
  kiemAnh: 1200,         // hỏi vision xem ảnh báo có đúng nội dung không
  vietLai: 6000,
};

// ==================== CÁC HẰNG SỐ KHÁC ====================
export const HAN_DUNG_NGAY = 90;              // chất liệu thời sự sống 90 ngày
export const SO_VONG_VIET_LAI_TOI_DA = 3;
export const NGUONG_MAU_TOI_THIEU = 5;        // dưới 5 bài thì không điều chỉnh tỷ trọng
export const BIEN_DO_DIEU_CHINH = 0.3;        // ±30% mỗi tuần
export const KHUNG_DO_NGAY = 30;              // khung quyết định kaizen
// CLIP_GIAY_MIN/MAX thuộc mô hình Clip CŨ (1 khung liên tục) — xem cảnh báo ở khối
// "CẤU TRÚC CLIP MỚI" phía trên. Giữ nguyên cho tới khi media.mjs viết lại, để
// không phá luồng dựng video đang chạy thật.
export const CLIP_GIAY_MIN = 15;
export const CLIP_GIAY_MAX = 20;
// Chốt 27/8/2026: bỏ hoàn toàn giọng đọc trên Clip ("chỉ làm clip text và nhạc
// thôi") — hạ về 0 thay vì xoá hẳn hằng số, để không phải sửa lại chỗ đọc biến này
// ở scripts/noi-dung.mjs (soGiong sẽ luôn ra 0, không chọn giọng đọc cho bài nào).
export const VOICEOVER_CLIP_MOI_TUAN = 0;
export const SO_LAN_BO_TOI_DA = 3;            // chủ đề bị bỏ 3 lần thì ngừng đề xuất

export const LINK_QUIZ = optionalEnv("LINK_QUIZ", "https://landing-page-psi-two-92.vercel.app/quiz");
export const LINK_CHUYEN_TIEP = optionalEnv("LINK_CHUYEN_TIEP", ""); // vd https://tiara-bot.vercel.app/r

// Loại chất liệu có hạn dùng (thời sự). Các loại khác dùng vĩnh viễn.
export const LOAI_CO_HAN = ["Thực trạng xã hội"];

// ==================== NGÀY GIỜ (giờ Việt Nam, UTC+7) ====================
// Tính hẳn bằng UTC thay vì setHours theo giờ máy — chạy trên GitHub Actions (UTC)
// hay chạy tay trên máy Việt Nam đều ra cùng kết quả.
export function nowVietnam() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}
export function isoDateVietnam(d) {
  return d.toISOString().slice(0, 10);
}
export function congNgay(d, n) {
  return new Date(d.getTime() + n * 24 * 3600 * 1000);
}
export function thuTrongTuan(d) {
  return d.getUTCDay(); // 0 = Chủ nhật
}

