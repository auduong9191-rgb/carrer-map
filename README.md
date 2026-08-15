# Tiara Edu — Bộ máy tự động content Facebook

Repo này chạy hoàn toàn tự động trên GitHub Actions (miễn phí), không phụ thuộc Cowork/Claude phải đang mở. Có 4 "agent" độc lập, chạy theo lịch riêng:

1. **`research-listen`** (chạy mỗi ngày, ~5h sáng): lấy trước danh sách **từ khóa đang xu hướng tìm kiếm tại Việt Nam hôm nay** (Google Trends, RSS công khai, không cần API key), rồi dùng Gemini + Google Search tìm tin tức mới về kỳ thi THPT/tuyển sinh và thị trường lao động thanh niên — ưu tiên chủ đề trùng/liên quan đến từ khóa xu hướng để nội dung bám sát đúng điều xã hội đang thực sự quan tâm thay vì tự nghĩ ra. Đồng thời đọc bình luận gần đây trên Facebook Page để nắm mối quan tâm thật của phụ huynh. Chỉ **ghi thêm chất liệu mới vào Notion** (trạng thái Nháp) — không tự đăng gì cả.
2. **`weekly-report`** (chạy mỗi Chủ nhật 17h chiều, TRƯỚC weekly-plan): tổng hợp hiệu quả các bài đã đăng theo **3 khung thời gian lồng nhau — Tuần (7 ngày) / Tháng (30 ngày) / Quý (90 ngày)** — để tránh kết luận sai do mẫu quá nhỏ (khung Quý càng chạy lâu càng ổn định). Xếp hạng theo lượt click vào link (proxy gần chuyển đổi nhất) và tương tác thật (bình luận + chia sẻ), so sánh hiệu quả giữa các nhóm chất liệu. **Quan trọng: không chỉ ghi báo cáo để đọc — còn tự ghi "Điểm hiệu quả" ngược lại từng chất liệu trong ngân hàng sự thật (dựa trên khung Quý), để `weekly-plan` tuần sau tự động ưu tiên khai thác thêm chất liệu đang chứng minh hiệu quả thật.**
3. **`weekly-plan`** (chạy mỗi Chủ nhật 20h tối): lấy chất liệu từ ngân hàng sự thật, ghép thành **35 bài cho cả tuần** (5 bài/ngày: 3 bài viết + ảnh, 2 clip), viết caption nháp đúng văn phong Tiara Edu, rồi ghi hết vào database Notion **"Kế hoạch tuần"** ở trạng thái "Chờ duyệt". Với bài viết + ảnh, tự chọn kiểu ảnh (Quote card / Infographic / Minh hoạ) theo phong cách cố định trong `scripts/image-style.md` — xem mục "Đổi phong cách hình ảnh" bên dưới. Với Clip, tự viết nội dung thẻ chữ (tiêu đề + các ý checklist) — xem mục "Clip chạy chữ" bên dưới. Không tạo ảnh/video thật, không đăng bài.
4. **`daily-publish`** (chạy 5 lần/ngày, đúng giờ 07:00 / 11:30 / 17:00 / 20:00 / 21:30 giờ VN): với đúng khung giờ đang chạy, tìm dòng tương ứng trong "Kế hoạch tuần" — **nếu dòng đó đã được đổi Trạng thái thành "Đã duyệt"**, mới tạo ảnh hoặc dựng Clip thật và đăng lên Facebook Page, rồi cập nhật lại trạng thái "Đã đăng" + link bài + ID bài đăng (dùng cho `weekly-report` tuần sau). Nếu dòng chưa duyệt, nó **bỏ qua, không đăng gì**.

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

**Cập nhật theo nghiên cứu thị trường (13/8, chỉnh lại ngày 13/8):** đã bổ sung vào `writing-style.md` các insight chốt từ bộ tài liệu nghiên cứu thị trường/chân dung khách hàng/offer — khách hàng trung tâm là **người mẹ** (không phải học sinh), MỘT cột luận điểm chính (không phải kim chỉ nam bắt buộc cho mọi bài) về **"sĩ diện gia đình"** — khai thác đúng góc: chính các mẹ hôm nay từng là nạn nhân của áp lực sĩ diện từ bố mẹ mình khi còn nhỏ, giờ muốn phá vỡ vòng lặp đó cho con (khơi gợi bản năng bảo vệ con, KHÔNG ngụ ý mẹ hiện đang áp sĩ diện lên con), cách gieo hạt nhẹ cho Relationship Map theo đúng chiều hướng này, và góc phụ "năng lực thích ứng" cho Gen Z. Đồng thời đã thêm chất liệu mới vào ngân hàng sự thật trên Notion đúng các insight này (khảo sát Soha về nỗi lo thật của mẹ, case flagship "con học giỏi vẫn trượt vì thiếu chiến lược", luận điểm sĩ diện theo góc nạn nhân-cũ/muốn-bảo-vệ-con, câu gieo hạt Relationship Map, insight năng lực thích ứng Gen Z) — `weekly-plan` sẽ tự dùng các chất liệu này ở các lần chạy tới.

## Đổi phong cách hình ảnh

Sửa trực tiếp `scripts/image-style.md` — đây là bản "cố định phong cách ảnh" (giống vai trò 1 Gem/persona riêng, nhưng viết thẳng vào hệ thống vì Gem trên app Gemini không áp dụng được cho việc gọi API tự động). Bản hiện tại được viết lại (13/8) sau khi xem trực tiếp 16 ảnh Âu Dương tự thiết kế — không còn theo hướng "quiet luxury pastel tối giản" như bản đầu nữa, mà mô tả đúng phong cách thật: card kiến thức đậm thông tin, ánh sáng 3D thật (không phẳng), nền jewel-tone đậm hoặc marble sáng. Sửa file này để chỉnh màu sắc, kiểu chữ, khi nào dùng kiểu ảnh nào — không cần sửa code, lần chạy `weekly-plan` tiếp theo tự áp dụng.

Với mỗi bài viết + ảnh (không áp dụng cho Clip), hệ thống tự chọn 1 trong 3 kiểu ảnh tuỳ nội dung:
- **Checklist card** (dùng nhiều nhất) — tiêu đề lớn + 3-7 mục đánh số/có icon, mỗi mục 1 dòng đậm + 1 dòng giải thích, thường có 1 món ăn/vật thể chụp thật làm điểm nhấn giữa khung. Dùng cho hầu hết nội dung dinh dưỡng/mẹo.
- **Lưới tham khảo (grid)** — lưới nhiều ảnh vuông nhỏ (món ăn/nguyên liệu) xếp theo nhóm có tiêu đề, dùng khi chất liệu là liệt kê/so sánh nhiều lựa chọn cùng loại.
- **Poster hero** — 1 chủ thể lớn (ảnh người thật hoặc hình minh hoạ ấn tượng) + tiêu đề rất lớn, dùng cho bài sự kiện/workshop/thương hiệu cá nhân.

Phong cách chung: card thông tin sang trọng, nền đậm jewel-tone (burgundy/xanh rêu đậm/đen, thường có vân đá hoặc gradient nhẹ) hoặc nền sáng marble/kem ấm — chọn tuỳ tâm trạng bài, không cố định 1 màu. Mọi vật thể/món ăn trong ảnh bắt buộc có ánh sáng và đổ bóng thật kiểu ảnh chụp studio (xem chi tiết trong `image-style.md`) — đây là điểm mấu chốt để ảnh có chiều sâu, không bị phẳng như ảnh AI đại trà. Cột **"Kiểu ảnh"** trong database "Kế hoạch tuần" cho biết hệ thống đã chọn kiểu nào cho từng bài, để duyệt nhanh hơn mà không cần đọc hết prompt ảnh.

**Logo là thật, không phải AI vẽ.** `daily-publish` tự dán file logo gốc (`assets/logo/tiara-logo.png` — xuất thẳng từ file logo thật Âu Dương gửi, giữ nguyên nội dung, chỉ xử lý cho nền trong suốt) vào góc dưới bên trái mọi ảnh sau khi Gemini tạo ảnh nền xong — bằng `ffmpeg` (hàm `overlayLogo` trong `scripts/lib.mjs`), không qua AI, nên logo luôn chính xác 100% pixel, không bao giờ méo/sai chi tiết. Kích thước logo tự tính theo % chiều rộng ảnh (mặc định ~16%) nên đúng tỉ lệ dù Gemini trả về ảnh khung hình nào. Khi viết prompt ảnh, AI được dặn chừa sẵn khoảng trống ở góc đó và **tuyệt đối không tự vẽ logo/vương miện/chữ "Tiara" nào cả**.

Nếu sau này muốn đổi vị trí/kích thước/góc dán logo, sửa các tham số `widthRatio`/`marginRatio`/`position` khi gọi `overlayLogo()` trong `scripts/daily-publish.mjs` (hoặc nhắn lại nhờ chỉnh giúp). Muốn đổi hẳn file logo, thay file `assets/logo/tiara-logo.png` (cần PNG nền trong suốt).

## Clip chạy chữ (thay cho Veo)

Bản này KHÔNG còn dùng Veo để tạo video AI cho Clip nữa (Veo tạo video thật khá tốn kém và hay lỗi thời theo README cũ). Thay vào đó, Clip là dạng **"thẻ chữ chạy trên màn hình"** — đúng kiểu content đang hot trên Reels giáo dục (tiêu đề bắt mắt + vài ý gạch đầu dòng có dấu ✓, dễ đọc lướt) — dựng hoàn toàn bằng code (`ffmpeg`, không qua AI tạo video), gồm:

- **Ảnh nền**: 1 ảnh AI (Gemini) tông ấm áp sang trọng (sẽ bị làm mờ/tối bớt nên không cần chi tiết phức tạp), có hiệu ứng phóng to chậm (Ken Burns) cho đỡ tĩnh.
- **Thẻ chữ**: phủ gần hết khung hình, đúng bảng màu Tiara Edu (pastel mặc định, đỏ burgundy khi `importantAnnouncement = true`) — tiêu đề + 3-5 ý (mỗi ý 1 dòng tiêu đề ngắn có dấu ✓ + 1 dòng giải thích), tự xuống dòng vừa khung, không cần chỉnh tay.
- **Nhạc nền không lời**: chọn ngẫu nhiên 1 file trong `assets/music/` (bạn tự tải từ Meta Sound Collection — xem `assets/music/README.md` để biết cách lấy nhạc hợp pháp cho Facebook Page). Nếu thư mục chưa có file nào, clip vẫn dựng được, chỉ là chưa có nhạc.
- **Giọng đọc tiếng Việt (thỉnh thoảng)**: mỗi tuần chỉ đúng **2 trong 14 Clip** có giọng đọc thật (Gemini TTS, đọc lại đúng nội dung thẻ chữ theo văn phong tự nhiên) — 12 Clip còn lại là "chạy chữ" thuần, chỉ có nhạc nền. Đổi tỉ lệ này ở hằng số `VOICEOVER_CLIPS_PER_WEEK` đầu file `scripts/weekly-plan.mjs`.

Nội dung thẻ chữ + prompt ảnh nền + kịch bản giọng đọc (nếu có) được `weekly-plan` ghi gộp vào đúng cột **"Prompt ảnh/clip"** trên Notion theo dạng có nhãn rõ ràng (`[TIÊU ĐỀ THẺ]`, `[DANH SÁCH Ý]`, `[GHI CHÚ CUỐI]`, `[KỊCH BẢN GIỌNG ĐỌC]`...) — Âu Dương có thể đọc/sửa trực tiếp y như văn bản thường khi duyệt trên Notion, không cần biết code.

**Về font chữ:** workflow `daily-publish.yml` tự cài font hỗ trợ tiếng Việt (`fonts-noto-core`) và tự dò đúng đường dẫn font qua lệnh `fc-match` mỗi lần chạy — không hard-code tên file, để không bị vỡ nếu Ubuntu đổi cách đóng gói font sau này.

**Nếu muốn đổi bố cục/màu thẻ chữ:** sửa hàm `composeClipVideo` trong `scripts/lib.mjs` (phần `CLIP_COLORS` để đổi màu, các biến `titleSize/headingSize/detailSize` để đổi cỡ chữ).

## Về việc đọc bình luận Facebook (CSKH)

`research-listen` chỉ đọc **bình luận công khai trên các bài đăng của Page** (quyền `pages_read_engagement` đã có sẵn) — đủ để dùng ngay, không cần xin thêm quyền gì. Đọc tin nhắn Messenger cần quyền `pages_messaging` và nhiều khả năng phải qua App Review của Meta, nên **chưa làm ở bản này** — có thể làm ở giai đoạn sau nếu cần.

## Đổi tên model Gemini (nếu Google cập nhật model mới)

Model mặc định đặt trong `scripts/lib.mjs`: `gemini-3.6-flash` (văn bản), `gemini-3.1-flash-image` (ảnh, gọi qua Interactions API), `gemini-2.5-flash-preview-tts` (giọng đọc, dùng cho Clip có giọng đọc). Không cần sửa code — chỉ cần thêm biến môi trường/secret `GEMINI_TEXT_MODEL` / `GEMINI_IMAGE_MODEL` / `GEMINI_TTS_MODEL` với giá trị model mới vào các file workflow. Muốn đổi giọng đọc (mặc định "Kore"), thêm secret `GEMINI_TTS_VOICE` — danh sách giọng: ai.google.dev/gemini-api/docs/speech-generation. Danh sách model hiện hành: ai.google.dev/gemini-api/docs/models

**Ghi chú quan trọng (8/2026):** Google đổi tên/API model Gemini khá thường xuyên và đôi khi khai tử rất gấp (Imagen — model tạo ảnh cũ — bị ngừng hẳn chỉ vài ngày sau khi có thông báo). Bản này đã cập nhật sang model mới nhất tại thời điểm build, nhưng nếu vài tháng sau `daily-publish` báo lỗi dạng "model ... is no longer available" hoặc HTTP 404, đây gần như chắc chắn là do Google đổi model — không phải lỗi cấu hình. Cách sửa nhanh nhất: đổi giá trị secret tương ứng theo tên model mới nhất, không cần sửa code.

*(Ghi chú: hàm `geminiGenerateVideo` gọi model Veo để tạo video AI thật đã được gỡ khỏi `scripts/lib.mjs` (15/8) vì không còn dùng ở đâu từ khi đổi Clip sang dạng "chạy chữ" ở trên. Nếu sau này muốn quay lại hướng video AI thật, cần viết lại hàm này — xem lịch sử git hoặc bản README cũ để tham khảo.)*

