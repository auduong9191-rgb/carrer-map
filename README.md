# Tiara Edu — Bộ máy tự động content Facebook

Repo này chạy hoàn toàn tự động trên GitHub Actions (miễn phí), không phụ thuộc Cowork/Claude phải đang mở. Có 4 "agent" độc lập, chạy theo lịch riêng:

1. **`research-listen`** (chạy mỗi ngày, ~5h sáng): dùng Gemini + Google Search tìm tin tức mới về kỳ thi THPT/tuyển sinh và thị trường lao động thanh niên, đồng thời đọc bình luận gần đây trên Facebook Page để nắm mối quan tâm thật của phụ huynh. Chỉ **ghi thêm chất liệu mới vào Notion** (trạng thái Nháp) — không tự đăng gì cả.
2. **`weekly-report`** (chạy mỗi Chủ nhật 17h chiều, TRƯỚC weekly-plan): tổng hợp hiệu quả các bài đã đăng theo **3 khung thời gian lồng nhau — Tuần (7 ngày) / Tháng (30 ngày) / Quý (90 ngày)** — để tránh kết luận sai do mẫu quá nhỏ (khung Quý càng chạy lâu càng ổn định). Xếp hạng theo lượt click vào link (proxy gần chuyển đổi nhất) và tương tác thật (bình luận + chia sẻ), so sánh hiệu quả giữa các nhóm chất liệu. **Quan trọng: không chỉ ghi báo cáo để đọc — còn tự ghi "Điểm hiệu quả" ngược lại từng chất liệu trong ngân hàng sự thật (dựa trên khung Quý), để `weekly-plan` tuần sau tự động ưu tiên khai thác thêm chất liệu đang chứng minh hiệu quả thật.**
3. **`weekly-plan`** (chạy mỗi Chủ nhật 20h tối): lấy chất liệu từ ngân hàng sự thật, ghép thành **35 bài cho cả tuần** (5 bài/ngày: 3 bài viết + ảnh, 2 clip), viết caption nháp + prompt ảnh/clip đúng văn phong Tiara Edu, rồi ghi hết vào database Notion **"Kế hoạch tuần"** ở trạng thái "Chờ duyệt". Không tạo ảnh/video thật, không đăng bài.
4. **`daily-publish`** (chạy 5 lần/ngày, đúng giờ 07:00 / 11:30 / 17:00 / 20:00 / 21:30 giờ VN): với đúng khung giờ đang chạy, tìm dòng tương ứng trong "Kế hoạch tuần" — **nếu dòng đó đã được đổi Trạng thái thành "Đã duyệt"**, mới tạo ảnh (Nano Banana) hoặc video (Veo) và đăng thật lên Facebook Page, rồi cập nhật lại trạng thái "Đã đăng" + link bài + ID bài đăng (dùng cho `weekly-report` tuần sau). Nếu dòng chưa duyệt, nó **bỏ qua, không đăng gì**.

## Vòng duyệt hàng tuần — quy trình dùng thực tế

1. Chiều Chủ nhật (17h), hệ thống tự viết báo cáo hiệu quả tuần vừa qua vào Notion — bài nào có nhiều lượt click vào link nhất, bài nào có tương tác thật nhất, nhóm chất liệu nào đang hiệu quả nhất.
2. Tối Chủ nhật (20h), hệ thống tự viết nháp cả tuần mới vào database Notion "Kế hoạch tuần".
3. Âu Dương đọc báo cáo tuần trước để biết hướng nào đang hiệu quả, rồi mở "Kế hoạch tuần" đọc từng dòng, sửa trực tiếp cột "Caption nháp" / "Prompt ảnh/clip" nếu cần (có thể chủ động thêm bài khai thác góc chất liệu đang hiệu quả nếu muốn).
4. Với dòng nào ưng ý, đổi cột "Trạng thái" từ "Chờ duyệt" sang **"Đã duyệt"**. Dòng nào không muốn đăng thì để nguyên hoặc đổi thành "Bỏ qua".
5. Cả tuần sau đó máy tự chạy, đúng giờ sẽ kiểm tra và đăng đúng những dòng đã "Đã duyệt".
6. Không cần làm gì thêm — nếu quên duyệt một dòng, máy sẽ tự bỏ qua giờ đó (an toàn, không đăng bừa).

## Về báo cáo hiệu quả tuần — "chuyển đổi" ở đây nghĩa là gì

Mục tiêu của Tiara Edu là **chuyển đổi** (số người làm bài test VAKAD), không phải viral, nên báo cáo tuần cố tình KHÔNG xếp hạng theo lượt like/reaction (chỉ số "rẻ tiền", dễ viral nhưng không phản ánh quan tâm thật). Báo cáo dùng 2 tiêu chí:
- **Lượt click vào link** — Facebook đo được số người bấm vào link trong bài (gồm link `/quiz`). Đây là proxy GẦN với chuyển đổi nhất mà không cần đụng vào landing page.
- **Bình luận + chia sẻ** — phản ánh mức độ quan tâm nghiêm túc hơn like, vì cần bỏ công sức hơn.

**3 khung thời gian lồng nhau, không phải chỉ 1 tuần:** mỗi lần chạy, `weekly-report` tính lại cả 3 khung — Tuần (7 ngày gần nhất), Tháng (30 ngày gần nhất), Quý (90 ngày gần nhất) — và ghi cả 3 vào cùng 1 trang báo cáo. Lý do: nếu chỉ nhìn đúng 1 tuần, mẫu số liệu quá nhỏ (có tuần chỉ đăng vài bài) nên dễ kết luận sai (ví dụ 1 bài ăn may nhiều click bị tưởng là "công thức đúng"). Khung Tháng và Quý giúp nhìn xu hướng ổn định hơn qua nhiều bài, nhiều tuần. Trong ~3 tháng đầu vận hành, khung Quý (90 ngày) gần như chính là "toàn bộ dữ liệu từ lúc bắt đầu" — càng chạy lâu, khung Quý càng có ý nghĩa như 1 lát cắt "quý gần nhất" ổn định thay vì lệ thuộc vào vài bài đầu tiên.

**Vòng phản hồi ngược lại `weekly-plan` (quan trọng, không chỉ để đọc):** ngoài viết báo cáo cho Âu Dương đọc, mỗi lần chạy `weekly-report` còn tự tính "Điểm hiệu quả" (trung bình lượt click/bài, dựa trên khung Quý cho ổn định) rồi **ghi ngược con số này vào đúng dòng chất liệu tương ứng trong ngân hàng sự thật**. Tuần sau, khi `weekly-plan` chọn chất liệu để lên kế hoạch, nó không chỉ ưu tiên chất liệu ít dùng nhất nữa mà còn nghiêng nhẹ về chất liệu đang chứng minh hiệu quả thật (có kèm ghi chú gợi ý khai thác thêm góc độ khác của chất liệu đó, tránh lặp y nguyên bài cũ). Nói cách khác: Âu Dương không cần tự tay đọc báo cáo rồi đi sửa kế hoạch tuần — hệ thống tự khép vòng, báo cáo tuần này ảnh hưởng trực tiếp đến việc chọn chất liệu của tuần sau. Đọc báo cáo vẫn hữu ích để hiểu **vì sao** hệ thống đang nghiêng về hướng nào, và để chủ động thêm bài khai thác nếu muốn.

**Giới hạn cần biết:** "Click vào link" KHÔNG phải là "đã làm xong bài test VAKAD" — nó chỉ là đã bấm vào, có thể chưa hoàn thành. Để đo chính xác tỷ lệ hoàn thành quiz theo từng bài, cần gắn Google Analytics hoặc Facebook Pixel lên landing page (`landing-page-psi-two-92.vercel.app`) kèm mã theo dõi (UTM) riêng cho từng bài đăng — việc này **chưa làm ở bản hiện tại** vì cần thêm quyền truy cập vào code landing page. Nếu sau này muốn nâng cấp lên đo chính xác, nhắn lại để làm tiếp phần này.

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
4. Chạy thử `Weekly report` — **lưu ý: cần ít nhất vài dòng đã ở trạng thái "Đã đăng" và có "FB Post ID"** (tức là đã chạy `Daily publish` thật ít nhất 1-2 lần) thì báo cáo mới có dữ liệu để đọc; nếu chưa có dòng nào đủ điều kiện, workflow vẫn chạy xong bình thường nhưng báo cáo sẽ trống/toàn số 0 — không phải lỗi, chỉ là chưa có dữ liệu. Sau khi chạy, vào trang Notion cha kiểm tra xem trang báo cáo mới đã xuất hiện chưa, và (nếu có ít nhất 1 chất liệu đủ dữ liệu) kiểm tra cột "Điểm hiệu quả (click TB)" trong ngân hàng sự thật đã được ghi số chưa.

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

Model mặc định đặt trong `scripts/lib.mjs`: `gemini-3.6-flash` (văn bản), `gemini-3.1-flash-image` (ảnh, gọi qua Interactions API), `veo-3.1-generate-preview` (video). Không cần sửa code — chỉ cần thêm biến môi trường/secret `GEMINI_TEXT_MODEL` / `GEMINI_IMAGE_MODEL` / `GEMINI_VIDEO_MODEL` với giá trị model mới vào các file workflow. Danh sách model hiện hành: ai.google.dev/gemini-api/docs/models

**Ghi chú quan trọng (8/2026):** Google đổi tên/API model Gemini khá thường xuyên và đôi khi khai tử rất gấp (Imagen — model tạo ảnh cũ — bị ngừng hẳn chỉ vài ngày sau khi có thông báo). Bản này đã cập nhật sang model mới nhất tại thời điểm build, nhưng nếu vài tháng sau `daily-publish` báo lỗi dạng "model ... is no longer available" hoặc HTTP 404, đây gần như chắc chắn là do Google đổi model — không phải lỗi cấu hình. Cách sửa nhanh nhất: đổi giá trị secret `GEMINI_TEXT_MODEL`/`GEMINI_IMAGE_MODEL`/`GEMINI_VIDEO_MODEL` theo tên model mới nhất, không cần sửa code.
