# Tiara Edu — Bộ máy tự động content Facebook

Repo này chạy hoàn toàn tự động trên GitHub Actions (miễn phí), không phụ thuộc Cowork/Claude phải đang mở. Có 3 "agent" độc lập, chạy theo lịch riêng:

1. **`research-listen`** (chạy mỗi ngày, ~5h sáng): dùng Gemini + Google Search tìm tin tức mới về kỳ thi THPT/tuyển sinh và thị trường lao động thanh niên, đồng thời đọc bình luận gần đây trên Facebook Page để nắm mối quan tâm thật của phụ huynh. Chỉ **ghi thêm chất liệu mới vào Notion** (trạng thái Nháp) — không tự đăng gì cả.
2. **`weekly-plan`** (chạy mỗi Chủ nhật 20h tối): lấy chất liệu từ ngân hàng sự thật, ghép thành **35 bài cho cả tuần** (5 bài/ngày: 3 bài viết + ảnh, 2 clip), viết caption nháp + prompt ảnh/clip đúng văn phong Tiara Edu, rồi ghi hết vào database Notion **"Kế hoạch tuần"** ở trạng thái "Chờ duyệt". Không tạo ảnh/video thật, không đăng bài.
3. **`daily-publish`** (chạy 5 lần/ngày, đúng giờ 07:00 / 11:30 / 17:00 / 20:00 / 21:30 giờ VN): với đúng khung giờ đang chạy, tìm dòng tương ứng trong "Kế hoạch tuần" — **nếu dòng đó đã được đổi Trạng thái thành "Đã duyệt"**, mới tạo ảnh (Imagen) hoặc video (Veo) và đăng thật lên Facebook Page, rồi cập nhật lại trạng thái "Đã đăng" + link bài. Nếu dòng chưa duyệt, nó **bỏ qua, không đăng gì**.

## Vòng duyệt hàng tuần — quy trình dùng thực tế

1. Tối Chủ nhật, hệ thống tự viết nháp cả tuần vào database Notion "Kế hoạch tuần".
2. Âu Dương mở Notion, đọc từng dòng, sửa trực tiếp cột "Caption nháp" / "Prompt ảnh/clip" nếu cần.
3. Với dòng nào ưng ý, đổi cột "Trạng thái" từ "Chờ duyệt" sang **"Đã duyệt"**. Dòng nào không muốn đăng thì để nguyên hoặc đổi thành "Bỏ qua".
4. Cả tuần sau đó máy tự chạy, đúng giờ sẽ kiểm tra và đăng đúng những dòng đã "Đã duyệt".
5. Không cần làm gì thêm — nếu quên duyệt một dòng, máy sẽ tự bỏ qua giờ đó (an toàn, không đăng bừa).

## Việc cần làm 1 lần để kích hoạt (khoảng 20-25 phút)

### Bước 1 — Tạo repo trên GitHub

1. Vào github.com, bấm "New repository".
2. Đặt tên bất kỳ (ví dụ `tiara-edu-auto-content`), để chế độ **Private**.
3. Tải toàn bộ nội dung thư mục này lên repo — vào repo vừa tạo, bấm "Add file" → "Upload files", kéo thả toàn bộ file/folder trong gói này vào, rồi "Commit changes". **Giữ đúng cấu trúc thư mục** `.github/workflows/*.yml` và `scripts/*.mjs`.

### Bước 2 — Tạo Notion Integration

1. Vào notion.so/my-integrations → "New integration", đặt tên (ví dụ "Tiara Edu Auto"), chọn đúng workspace → Submit.
2. Copy "Internal Integration Secret" (chuỗi bắt đầu bằng `ntn_` hoặc `secret_`) — đây là giá trị `NOTION_TOKEN`.
3. Vào trang Notion "nội dung content định hướng cho con" (trang cha chứa cả 2 database bên dưới) → bấm "..." góc trên phải → "Connections" → thêm integration vừa tạo. Làm ở cấp trang cha là đủ, sẽ áp dụng cho cả 2 database con.
   - Database "Ngan-hang-su-thuc-backfill.csv" (ngân hàng sự thật) — đã có sẵn dữ liệu, id đã điền cứng trong code.
   - Database "Kế hoạch tuần — Tiara Edu" (mới tạo) — id cũng đã điền cứng trong code.
   - Nếu sau này bạn tạo lại 1 trong 2 database ở nơi khác, cần sửa lại `NOTION_FACTS_DATA_SOURCE_ID` / `NOTION_WEEKLY_DATA_SOURCE_ID` trong `scripts/*.mjs` hoặc truyền qua biến môi trường/secret cùng tên.

### Bước 3 — Thêm Secrets vào GitHub repo

Vào repo → Settings → Secrets and variables → Actions → "New repository secret". Thêm 4 secret:

| Tên secret | Giá trị |
|---|---|
| `NOTION_TOKEN` | Internal Integration Secret ở Bước 2 |
| `FB_PAGE_ID` | `1278499775343813` (Page "Cùng con định hướng") |
| `FB_PAGE_ACCESS_TOKEN` | Page Access Token **dài hạn** (xem lưu ý bên dưới) |
| `GEMINI_API_KEY` | API key tại aistudio.google.com/apikey (dùng key đã bật billing) |

**Lưu ý quan trọng về Access Token:** token phải là loại đã qua bước "Extend Access Token" tại developers.facebook.com/tools/debug/accesstoken (long-lived, thường sống được ~60 ngày, không phải vài giờ). Khi token gần hết hạn hoặc Action báo lỗi liên quan `access_token`/`OAuthException`, quay lại quy trình cũ (Generate Access Token → Extend Access Token → lấy Page token qua `me/accounts`) để lấy token mới, rồi cập nhật lại secret này.

### Bước 4 — Chạy thử từng agent

Vào tab "Actions" → chọn từng workflow, bấm "Run workflow" để chạy thử ngay (không cần đợi lịch):

1. Chạy thử `Research listen` trước — xem log để chắc chắn Notion + Facebook + Gemini đều kết nối được.
2. Chạy thử `Weekly plan` — sau khi chạy xong, vào database "Kế hoạch tuần" trên Notion kiểm tra xem 35 dòng đã được tạo chưa, đọc thử vài caption xem văn phong có ổn không.
3. Duyệt thử 1 dòng bất kỳ (đổi Trạng thái thành "Đã duyệt"), rồi chạy thử `Daily publish` với ô "slot_time" điền đúng giờ của dòng đó, xem có đăng lên Facebook thật không.

## Đổi lịch chạy

Sửa dòng `cron` trong từng file `.github/workflows/*.yml`. Giờ trong cron là **giờ UTC**, giờ Việt Nam = UTC + 7 — dùng crontab.guru để tính cho chắc. `daily-publish.yml` có 5 dòng cron tương ứng 5 khung giờ, nếu đổi khung giờ nào thì phải sửa cả cron VÀ đoạn `case` bên trong file để khớp giờ mới.

## Khi ngân hàng sự thật ít chất liệu

Không giống bản cũ (mỗi chất liệu chỉ dùng 1 lần), bản này cho phép **1 chất liệu được dùng lại nhiều lần** ở các góc độ khác nhau — cột "Số lần đã dùng" giúp hệ thống luôn ưu tiên chất liệu ít dùng nhất trước. `research-listen` chạy hàng ngày sẽ dần bổ sung thêm chất liệu mới (đánh dấu "Nguồn chất liệu" = Research agent hoặc CSKH - bình luận Page) — các dòng này ở trạng thái Nháp và **chưa chắc đã có "Loại chất liệu"** (đặc biệt là chất liệu rút từ bình luận Facebook), Âu Dương nên tạt qua ngân hàng sự thật mỗi tuần để phân loại/duyệt lại trước khi `weekly-plan` dùng đến.

## Đổi văn phong

Sửa trực tiếp `scripts/writing-style.md`. Đây là bản văn phong công ty (xưng "mình"/"Tiara Edu", mở đầu bằng thực trạng xã hội, rẽ nhánh triết lý hoặc quan điểm thật) — lần chạy `weekly-plan` tiếp theo sẽ tự áp dụng bản mới. Ghi chú trong file: đây là bản đầu tiên chưa qua calibrate thật, nên đọc kỹ vài tuần đầu và tinh chỉnh thêm.

## Về việc tạo video (Veo)

Đây là phần **dễ thay đổi nhất theo thời gian** vì API video của Google còn khá mới. Hàm `geminiGenerateVideo` trong `scripts/lib.mjs` viết theo cơ chế long-running operation (gọi tạo video → chờ vài chục giây đến vài phút → tải video về) và có xử lý dự phòng cho vài dạng response khác nhau. Nếu `daily-publish` báo lỗi ở bước tạo clip, khả năng cao là Google đã đổi format API — kiểm tra https://ai.google.dev/gemini-api/docs/video và sửa lại hàm này cho khớp. Trong lúc chờ sửa, có thể tạm đổi tất cả slot "Clip" trong Kế hoạch tuần thành "Bài viết + ảnh" để không bị gián đoạn lịch đăng.

## Về việc đọc bình luận Facebook (CSKH)

`research-listen` chỉ đọc **bình luận công khai trên các bài đăng của Page** (quyền `pages_read_engagement` đã có sẵn) — đủ để dùng ngay, không cần xin thêm quyền gì. Đọc tin nhắn Messenger cần quyền `pages_messaging` và nhiều khả năng phải qua App Review của Meta, nên **chưa làm ở bản này** — có thể làm ở giai đoạn sau nếu cần.

## Đổi tên model Gemini (nếu Google cập nhật model mới)

Model mặc định đặt trong `scripts/lib.mjs`: `gemini-2.5-flash` (văn bản), `imagen-4.0-generate-001` (ảnh), `veo-3.0-generate-001` (video). Không cần sửa code — chỉ cần thêm biến môi trường/secret `GEMINI_TEXT_MODEL` / `GEMINI_IMAGE_MODEL` / `GEMINI_VIDEO_MODEL` với giá trị model mới vào các file workflow. Danh sách model hiện hành: ai.google.dev/gemini-api/docs/models
