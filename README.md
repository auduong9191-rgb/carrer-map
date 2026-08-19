# Tiara Edu — bộ máy nội dung tự động (bản 3.0, 19/8/2026)

Sáu agent chạy trên GitHub Actions + một webhook trên Vercel. Nội dung đi từ *nghe ngóng* → *lên kế hoạch* → *viết* → *Âu Dương duyệt* → *đăng* → *đo* → quay lại nuôi kế hoạch tuần sau.

---

## Nhịp một tuần

| Khi nào | Agent | Làm gì | Âu Dương làm gì |
|---|---|---|---|
| **hàng ngày 05:00** | Nghe | Google Trends, tin tức, bình luận Page → chất liệu mới | — |
| **hàng ngày 06:30** | Bảng tin | Gửi bảng tin hôm nay lên Telegram, ghim lại | — |
| **T6 17:00** | Báo cáo | Đo 4 chiều, sinh chỉ thị điều chỉnh, **hỏi mục tiêu tuần tới** | Nhắn trả lời một câu |
| **T7 08:00** | Kế hoạch | 35 tiêu đề + định dạng → bảng 1 | **Duyệt chủ đề trên Notion** |
| **T7 15:00** | Nội dung | Viết chi tiết 10 bài (CN + T2) | **Duyệt trên Telegram** |
| **T2–T6 09:00** | Nội dung | Viết chi tiết 5 bài cho hôm sau | Duyệt trên Telegram |
| **5 khung giờ/ngày** | Đăng | Làm ảnh/clip → đăng → bình luận link | — |
| **hàng ngày 21:45** | Bảng tin | Tổng kết ngày | — |

**Chủ nhật không phải mở máy.** Đó là điều kiện thiết kế: thứ 7 viết luôn cho cả CN và T2.

---

## Bảy bảng Notion

| # | Bảng | Số dòng | Ai ghi |
|---|---|---|---|
| 0 | Kho chủ đề | tăng dần | Nghe (tạo) · Báo cáo (điểm) · Đăng (lượt dùng) |
| 1 | Kế hoạch tuần | **≤35, về 0 giữa tuần** | Kế hoạch |
| 2 | Chờ viết nội dung | ≤35, vơi dần | chuyển từ bảng 1 khi duyệt |
| 3 | Nội dung tuần này | **≤10** | Nội dung |
| 4 | Kho tiêu đề để dành | vài chục | khi bỏ bài |
| 5 | Chỉ thị điều chỉnh | ~10 | Báo cáo ghi → Kế hoạch đọc |
| 6 | Gợi ý sửa | tăng dần | webhook Telegram |
| 7 | Lưu trữ đã đăng | tăng mãi | Đăng |

Một dòng đi qua **ba lần chuyển**: 1→2 (duyệt chủ đề) · 2→3 (viết xong) · 3→7 (đăng xong). Notion giữ nguyên page id khi chuyển nên không mất liên kết.

> **Bẫy phải nhớ:** bốn bảng 1·2·3·7 dùng **chung một bộ tên cột**. Cột nào không tồn tại ở bảng đích sẽ mất dữ liệu khi chuyển. Muốn thêm cột thì thêm ở **cả bốn bảng**, và khai báo trong `scripts/lib/cau-hinh.mjs` mục `C`.

---

## Cấu trúc code

```
scripts/
  lib/
    cau-hinh.mjs   — mọi hằng số, tên cột, ID. Sửa một chỗ, cả hệ thống theo.
    notion.mjs     — API thô + phân trang đầy đủ + chuyển trang giữa bảng
    gemini.mjs     — ĐIỀU PHỐI: ngân sách token, kiểm finishReason, thử lại 1 lần
    facebook.mjs   — đăng ảnh, đăng Reels (3 bước), bình luận, số liệu
    media.mjs      — ffmpeg: dựng ảnh, dựng clip, nhạc nền, 4 cửa lọc ảnh báo
    van-phong.mjs  — cắt writing-style.md theo khối
    telegram.mjs   — gửi tin, sửa tin tại chỗ, lô duyệt
    canh-bao.mjs   — gom mọi sự cố về một chỗ rồi đẩy Telegram
  nghe.mjs · ke-hoach.mjs · noi-dung.mjs · dang.mjs · bao-cao.mjs
  viet-lai.mjs · bang-tin.mjs
  tien-ich/do-nhac.mjs
api/
  telegram.js    — webhook nhận nút bấm (deploy lên Vercel, project RIÊNG)
  r/[ma].js      — đường chuyển tiếp đếm click
assets/
  backgrounds/   — 13 nền Bài viết + 14 nền Clip + backgrounds.json
  music/         — 5 bài Meta Sound Collection + music.json
  logo/
```

---

## Secrets cần đặt trong GitHub

Settings → Secrets and variables → Actions → New repository secret.

| Tên | Lấy ở đâu |
|---|---|
| `NOTION_TOKEN` | Notion integration đang dùng |
| `GEMINI_API_KEY` | Google AI Studio |
| `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN` | Meta for Developers |
| `TELEGRAM_BOT_TOKEN` | @BotFather |
| `TELEGRAM_CHAT_ID` | nhắn cho bot rồi mở `api.telegram.org/bot<TOKEN>/getUpdates` |
| `LINK_QUIZ` | link trang quiz |
| `LINK_CHUYEN_TIEP` | *(tuỳ chọn)* `https://<project-vercel>.vercel.app/r` — có thì mới đếm được click |

ID các bảng Notion **đã ghi sẵn trong code**, không cần đặt secret. Chỉ đặt khi muốn đổi bảng.

## Biến môi trường cho Vercel

`TELEGRAM_BOT_TOKEN` · `TELEGRAM_CHAT_ID` · `TELEGRAM_SECRET` (chuỗi bí mật tự đặt) · `NOTION_TOKEN` · `NOTION_DS_NOI_DUNG` · `NOTION_DS_KHO_TIEU_DE` · `NOTION_DS_LUU_TRU` · `NOTION_DS_CAU_HINH_TUAN` · `GITHUB_TOKEN` · `GITHUB_REPO` · `LINK_QUIZ`

Sau khi deploy, bảo Telegram gửi về webhook — chạy một lần trong trình duyệt:

```
https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://<project>.vercel.app/api/telegram&secret_token=<TELEGRAM_SECRET>
```

---

## Chạy thử mà không tốn tiền, không đăng nhầm

```bash
DRY_RUN=1 node scripts/noi-dung.mjs
```

`DRY_RUN=1` chạy hết luồng, in mọi thứ ra màn hình, **không ghi Notion, không gọi Facebook**. Dùng trước mỗi lần sửa lớn.

Trên GitHub: workflow *Hàng ngày — Viết nội dung* có ô `dry_run`, điền `1`.

---

## Bảy lỗi cũ đã chặn, và chặn ở đâu

| Lỗi cũ | Hậu quả | Chặn ở đâu |
|---|---|---|
| Gemini bị cắt ngang không ai biết | Bài cụt, ảnh sai phong cách | `gemini.mjs` — kiểm `finishReason`, ném lỗi thay vì trả text dở |
| JSON cắt dở vẫn parse được | Thiếu trường mà không cảnh báo | `gemini.mjs` — quét cân bằng ngoặc + kiểm đủ trường bắt buộc |
| Đọc Notion chặn ở 100 dòng | Đọc thiếu chất liệu khi kho vượt 100 | `notion.mjs` — `docTatCa` tự phân trang |
| Prompt ảnh rỗng → lấy caption làm prompt | Ảnh sai phong cách, chữ Việt sai dấu | `dang.mjs` — bỏ hẳn fallback, không dựng được thì bỏ slot |
| Đăng xong ghi Notion lỗi → chạy lại đăng trùng | Bài lên Facebook hai lần | `dang.mjs` — so-sánh-và-đặt "Đang đăng" trước khi gọi Facebook |
| Clip trả về video id thay vì post id | Mọi Clip bị chấm 0 điểm | `facebook.mjs` — hỏi thêm `post_id` |
| Nạp cả `writing-style.md` vào prompt | Bài nhận 7 mục tiêu mâu thuẫn cùng lúc | `van-phong.mjs` — cắt theo khối, prompt ngắn 2,6 lần |

---

## Vòng kaizen — hai vòng chạy song song

**Vòng số liệu** (hàng tuần) chỉnh *nói về cái gì*: Báo cáo đo 4 chiều → sinh bảng Chỉ thị → Kế hoạch đọc và ghi lý do vào cột **Căn cứ** của từng dòng. Mở kế hoạch ra là thấy ngay bài này được chọn vì cái gì.

Hai cái phanh: **dưới 5 bài thì không điều chỉnh** (vài tuần đầu gần như mọi thứ dưới ngưỡng — đó là kết quả đúng), và **không đổi quá ±30% mỗi tuần**, không bao giờ đưa một mục tiêu về 0.

**Vòng gợi ý sửa** (hàng tháng) chỉnh *nói như thế nào*: mỗi lời dặn của Âu Dương lưu vào bảng 6. Lỗi nào lặp từ 3 lần trở lên thì viết thẳng thành quy tắc mới trong `writing-style.md`.

**Thứ tự ưu tiên khi mâu thuẫn:** mục tiêu Âu Dương nhập > lịch mùa vụ > chỉ thị số liệu. Người nói sau cùng là Âu Dương, không phải số liệu — nếu không thì đúng lúc cần chuẩn bị mùa tháng 9 từ tháng 8, số liệu tháng 8 sẽ kéo ngược lại.

---

## Những chỗ nhạy cảm, đọc trước khi sửa

**Bộ kiểm ranh giới cứng là NGƯỜI GÁC CỔNG, không phải cảnh báo.** Vì đã chốt "quá 06:00 chưa duyệt thì tự duyệt nếu qua bộ kiểm", nó có quyền cho bài lên Page mà không ai đọc. Bảy tiêu chí chặn nằm trong `noi-dung.mjs`, hàm `kiemRanhGioi`. Nới lỏng chúng là nới lỏng lớp bảo vệ cuối cùng.

**Nhạc nền: chỉ dùng Meta Sound Collection.** Nhạc thương mại trên Page doanh nghiệp sẽ bị tắt tiếng hoặc bóp reach, và xảy ra âm thầm. Xem `assets/music/README.md`.

**Ảnh báo chỉ dùng cho Mục tiêu 5** và phải qua đủ 4 cửa lọc. Cửa 1 (chỉ nhận URL bài báo thật) là cửa quan trọng nhất — trang chủ thì `og:image` gần như luôn là logo toà soạn.

**Clip đăng qua `/video_reels`, không phải `/videos`.** Đây là khác biệt giữa "vào luồng phân phối Reels" và "một video thường không ai thấy".
