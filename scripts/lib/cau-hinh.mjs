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
  keHoachTuan: optionalEnv("NOTION_DS_KE_HOACH_TUAN", "e6cde1aa-c683-4110-a88a-886b556ae363"), // 1 · Kế hoạch tuần
  choViet:     optionalEnv("NOTION_DS_CHO_VIET",      "5aa4ad36-31a9-4cf7-a1f5-c54a6cafb9ec"), // 2 · Chờ viết nội dung
  noiDung:     optionalEnv("NOTION_DS_NOI_DUNG",      "c2c3fd4d-3233-4ea7-b645-28321ba412f3"), // 3 · Nội dung tuần này
  khoTieuDe:   optionalEnv("NOTION_DS_KHO_TIEU_DE",   "efc2ced8-b90b-4118-9608-1ac3c9564d6c"), // 4 · Kho tiêu đề để dành
  chiThi:      optionalEnv("NOTION_DS_CHI_THI",       "a2dad390-97d5-4bbd-84b5-f38973e9ea1a"), // 5 · Chỉ thị điều chỉnh
  goiYSua:     optionalEnv("NOTION_DS_GOI_Y_SUA",     "d81cc78d-01ba-447e-9c47-fd61e9e3189d"), // 6 · Gợi ý sửa
  luuTru:      optionalEnv("NOTION_DS_LUU_TRU",       "da99a41a-e869-4bdd-b53a-d486bf70c76f"), // 7 · Lưu trữ đã đăng
  cauHinhTuan: optionalEnv("NOTION_DS_CAU_HINH_TUAN", "2d68bf09-2a11-4955-8f67-8b5b482270a4"),
  thuVienTSH: optionalEnv("NOTION_DS_THU_VIEN_TSH", "9c3f49fb-4690-45bf-a8e6-ecb6b6389361"), // Thư viện GEIN — 228 mục, dùng chung workspace
  trichXuatTSH: optionalEnv("NOTION_DS_TRICH_XUAT_TSH", "22a9af42-8a2d-4f4b-a5d4-f0c0739c4c3a"), // 0b · 115 mục đã lọc, riêng Tiara Edu
};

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
  mucTieu: "Mục tiêu",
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
  soLanDaDung: "Số lần đã dùng",
  diemHieuQua: "Điểm hiệu quả",
  trangThai: "Trạng thái",
  hanDung: "Hạn dùng",
  mucTieuPhuHop: "Mục tiêu phù hợp",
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

// ==================== BẢY MỤC TIÊU ====================
// Tỷ trọng mặc định cho 35 bài/tuần. Báo cáo có thể điều chỉnh trong biên độ ±30%.
export const MUC_TIEU = [
  { id: 1, ten: "Nhận diện bản thân", khoi: "MỤC TIÊU 1", nguoiDoc: "con", clip: 12, baiViet: 0 },
  { id: 2, ten: "Giải mã bố mẹ", khoi: "MỤC TIÊU 2", nguoiDoc: "con", clip: 5, baiViet: 3 },
  { id: 3, ten: "Dẫn tới test", khoi: "MỤC TIÊU 3", nguoiDoc: "con", clip: 4, baiViet: 1 },
  { id: 4, ten: "Đào tạo thị trường", khoi: "MỤC TIÊU 4", nguoiDoc: "con", clip: 0, baiViet: 4 },
  { id: 5, ten: "Thực trạng & phân tích", khoi: "MỤC TIÊU 5", nguoiDoc: "mẹ", clip: 0, baiViet: 4 },
  { id: 6, ten: "Bằng chứng & uy tín", khoi: "MỤC TIÊU 6", nguoiDoc: "mẹ", clip: 0, baiViet: 2 },
  { id: 7, ten: "Mời mua", khoi: "MỤC TIÊU 7", nguoiDoc: "cả hai", clip: 0, baiViet: 0 },
];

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
  captionClip: 5000,
  theChu: 4000,          // rút thẻ chữ từ caption đã viết
  loiDoc: 3000,
  kiemDuyet: 6000,       // gộp lô 5 bài 1 lệnh — nghĩ nhiều nhất trong cả hệ thống
  timChatLieu: 8000,
  kiemAnh: 1200,         // hỏi vision xem ảnh báo có đúng nội dung không
  vietLai: 6000,
};

// ==================== CÁC HẰNG SỐ KHÁC ====================
export const HAN_DUNG_NGAY = 90;              // chất liệu thời sự sống 90 ngày
export const SO_VONG_VIET_LAI_TOI_DA = 2;
export const NGUONG_MAU_TOI_THIEU = 5;        // dưới 5 bài thì không điều chỉnh tỷ trọng
export const BIEN_DO_DIEU_CHINH = 0.3;        // ±30% mỗi tuần
export const KHUNG_DO_NGAY = 30;              // khung quyết định kaizen
export const CLIP_GIAY_MIN = 15;
export const CLIP_GIAY_MAX = 20;
export const VOICEOVER_CLIP_MOI_TUAN = 2;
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
