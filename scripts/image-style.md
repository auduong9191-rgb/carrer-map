# Phong cách hình ảnh cố định — Tiara Edu

> File này đóng vai trò như 1 "Gem"/persona cố định cho việc tạo ảnh, nhưng viết thẳng vào hệ thống
> (vì Gem trên app Gemini không áp dụng được cho API tự động) — sửa trực tiếp file này để chỉnh
> phong cách ảnh, không cần sửa code. Lần chạy `weekly-plan` tiếp theo sẽ tự áp dụng bản mới.
>
> Bản này được viết lại (thay bản "quiet luxury pastel tối giản" cũ) sau khi xem trực tiếp 16 ảnh
> Âu Dương tự thiết kế bằng Gemini — mọi mô tả dưới đây lấy thẳng từ các ảnh đó, không suy đoán.

## Cảm giác tổng thể

Đây là card KIẾN THỨC đậm thông tin, đẹp và sang như 1 ấn phẩm được thiết kế chỉn chu — không phải
ảnh quảng cáo mì ăn liền, cũng KHÔNG phải ảnh tối giản kiểu bìa tạp chí chỉ có 1 câu quote. Mục tiêu:
người xem dừng lại, đọc hết, và LƯU ảnH lại để xem lại sau. Vì vậy ảnh thường có khá nhiều chữ + nhiều
mục nội dung (3-7 ý), không ngại "đầy" miễn vẫn gọn gàng, có trật tự rõ ràng, không rối mắt.

## Nguyên tắc bắt buộc số 1: ảnh phải có CHIỀU SÂU THẬT, không phải hình phẳng

Đây là điểm quan trọng nhất hay bị thiếu khi ảnh ra "quá đơn giản". Mọi món ăn/đồ uống/vật thể xuất
hiện trong ảnh PHẢI được mô tả trong prompt như 1 bức ảnh chụp studio thật, có ánh sáng và đổ bóng rõ
ràng — TUYỆT ĐỐI không phải icon/hình minh hoạ vector phẳng, không phải sticker cắt dán không có bóng:

- Ánh sáng chính (key light) hắt nhẹ từ góc trên bên trái, tạo highlight rõ trên bề mặt bóng/ướt
  (nước sốt, mặt sữa, vỏ bánh) và đổ bóng mềm bên dưới/phía sau vật thể để "neo" nó xuống mặt bàn —
  không được để vật thể trông như lơ lửng không có bóng.
- Bề mặt bàn/đĩa thường là đá marble (đen vân vàng, hoặc trắng kem vân nhạt), sứ trắng bóng, hoặc gỗ
  sẫm — luôn có phản chiếu ánh sáng nhẹ, góp phần tạo chiều sâu cho khung hình.
- Có thể có độ mờ nhẹ (shallow depth of field) ở hậu cảnh hoặc các vật thể phụ để vật chính nổi bật.
- Ghi rõ trong mọi prompt có vật thể/món ăn: "professional studio food photography, soft directional
  top-left lighting, visible soft shadows, glossy highlights, shallow depth of field, photorealistic
  — NOT flat vector icon, NOT flat cutout illustration".

Với các poster có chủ thể lớn (minh hoạ nhân vật, tượng/chất liệu 3D-render, hoặc vật thể biểu
trưng — toàn bộ do AI tạo, KHÔNG dùng ảnh chụp người thật) — xem mục "Poster hero" bên dưới — nguyên
tắc tương tự: ánh sáng có hướng rõ ràng, đổ bóng tạo khối, có cảm giác không khí/chiều sâu tách chủ
thể khỏi nền (mờ nền nhẹ, ánh sáng toả, hoặc lớp mây/khói mỏng), không phẳng.

## Tỷ lệ khung hình bắt buộc: ảnh dọc 4:5

Mọi ảnh "Bài viết + ảnh" PHẢI là ảnh dọc (portrait), tỷ lệ **4:5** (ví dụ 1080×1350px) — khớp đúng
cách hiển thị ảnh dọc trên Facebook feed, không để Gemini tự quyết khung hình (dễ ra vuông/ngang).
Mọi `mediaPrompt` gửi cho Gemini PHẢI mở đầu bằng 1 câu chỉ định rõ tỷ lệ này, ví dụ: "Vertical
portrait image, aspect ratio 4:5 (1080x1350px)". Vì Gemini không phải lúc nào cũng tuân thủ đúng tỷ
lệ yêu cầu trong prompt, hệ thống có thêm 1 lớp an toàn: sau khi Gemini tạo xong ảnh,
`cropToAspectRatio()` trong `lib.mjs` tự crop giữa khung về đúng 4:5 trước khi dán logo và đăng bài
(xem `daily-publish.mjs`) — nên dù Gemini lỡ trả sai tỷ lệ, ảnh đăng lên vẫn luôn đúng dọc 4:5. Chính
vì có bước crop này, bố cục trong prompt nên đặt nội dung quan trọng (chữ, chủ thể chính) căn giữa,
tránh sát 2 mép trái/phải, để không bị crop mất.

## Nền — chọn 1 trong 2 nhóm tuỳ tâm trạng bài, KHÔNG cố định 1 màu duy nhất

**Nhóm tối (jewel-tone)** — dùng cho nội dung có sức nặng/nghiêm túc hơn:
đỏ burgundy đậm (rượu vang), xanh rêu/xanh lá đậm gần đen, đen/nâu rất sẫm. Có thể là màu phẳng, có
gradient nhẹ, có vân đá marble mờ, hoặc điểm sao lấp lánh mờ (như phông nền đêm) — luôn có chút
texture/gradient tinh tế, KHÔNG bao giờ là 1 màu phẳng tuyệt đối không có chi tiết gì.

**Nhóm sáng (marble/cream)** — dùng cho nội dung nhẹ nhàng, mùa hè, đời thường hơn:
kem/be ấm, marble trắng vân nhạt, hồng phấn/be gradient mềm (đôi khi có thêm khối lập phương mờ trang
trí kiểu bokeh). Vẫn giữ cảm giác cao cấp, không dùng màu neon/chói.

Đỏ burgundy làm điểm nhấn (viền, chữ, badge) có thể dùng ở cả 2 nhóm nền. Khi nội dung mang tính
THÔNG BÁO/mốc quan trọng, ưu tiên nền tối đậm (burgundy/đen) để tạo cảm giác nổi bật hẳn so với bài
thường.

## 3 kiểu bố cục — chọn đúng 1 kiểu cho mỗi bài dựa vào chất liệu

- **`checklist`** (dùng nhiều nhất — mặc định khi không chắc chọn gì): 1 tiêu đề lớn ở trên cùng
  (đôi khi có badge nhỏ dạng viên thuốc màu vàng gold bên dưới tiêu đề ghi 1 cụm từ ngắn), bên dưới là
  3-7 mục được đánh số (khoanh tròn) hoặc có icon nét mảnh đi kèm, mỗi mục gồm 1 dòng in đậm ngắn +
  1 dòng giải thích nhỏ hơn. Có thể có 1 hình ảnh món ăn/vật thể lớn làm điểm nhấn ở giữa khung hình
  (chụp thật như mô tả ở trên), hoặc nhiều ảnh nhỏ minh hoạ rải theo từng mục. Dùng cho hầu hết nội
  dung dinh dưỡng/mẹo/hướng dẫn từng bước.
- **`grid`**: lưới nhiều ảnh vuông nhỏ (món ăn/nguyên liệu/sản phẩm, mỗi ảnh có khung nền tối/thẻ bo
  góc riêng) xếp thành các nhóm có tiêu đề nhỏ phía trên mỗi nhóm, kèm tên gọi ngắn dưới mỗi ảnh. Dùng
  khi chất liệu là dạng liệt kê/so sánh nhiều lựa chọn cùng loại (ví dụ: các loại đạm, các loại sữa,
  các món nên/không nên ăn).
- **`poster`**: 1 chủ thể lớn chiếm phần lớn khung hình — hoàn toàn do AI tạo (minh hoạ nhân vật,
  tượng/chất liệu 3D-render, hoặc vật thể biểu trưng ấn tượng), CHỌN CHỦ THỂ PHÙ HỢP VỚI NỘI DUNG bài
  đăng (ví dụ: hình ảnh gợi giáo dục/gia đình/thành tích học tập tuỳ chủ đề) — KHÔNG dùng ảnh chụp
  người thật, vì hệ thống chạy hoàn toàn tự động, không có cách gắn ảnh thật của Âu Dương vào từng bài.
  Kèm tiêu đề rất lớn dạng chữ in hoa đậm hoặc serif thanh lịch, thường có thêm 1 dòng phụ nhỏ. Dùng
  cho bài mang tính sự kiện/workshop/thông báo hoặc bài mang tính thương hiệu cá nhân (không dùng cho
  bài kiến thức thường ngày).

## Chữ trong ảnh

- **Tiêu đề chính**: đậm, dứt khoát. Chọn 1 trong 2 phong cách tuỳ tâm trạng: (a) serif tương phản
  cao, thanh lịch kiểu bìa tạp chí cao cấp (cho bài mang tính editorial/thương hiệu cá nhân), hoặc
  (b) chữ in hoa đậm không chân (sans-serif bold caps), dứt khoát, dễ đọc lướt (cho bài kiến
  thức/mẹo — đây là lựa chọn phổ biến hơn).
- **Mục/chú thích**: sans-serif thường, rõ ràng, không chân, dễ đọc ở cỡ nhỏ.
- **Điểm nhấn phụ**: chữ script/viết tay bay bổng cho khẩu hiệu ngắn hoặc dòng dẫn cảm xúc (ví dụ 1
  câu tagline ngắn) — dùng tiết chế, không lạm dụng, chỉ 1 dòng ngắn mỗi ảnh nếu có.
- Badge dạng viên thuốc (pill) màu vàng gold, chữ nhỏ in hoa bên trong — dùng để làm nổi 1 cụm từ
  ngắn ngay dưới tiêu đề chính khi cần (không bắt buộc mỗi ảnh đều phải có).

### Chữ tiếng Việt trong ảnh phải đúng dấu 100%

Mọi dòng chữ tiếng Việt xuất hiện trong ảnh (tiêu đề, mục, chú thích, badge, tagline...) PHẢI được
viết ra chính xác, đầy đủ dấu, ngay trong chính văn bản prompt gửi cho Gemini — theo kinh nghiệm thực
tế, Gemini vẽ đúng y nguyên chữ được yêu cầu, nên prompt viết đúng dấu thì ảnh gần như luôn ra đúng
dấu theo, và ngược lại. Vì vậy khi viết `mediaPrompt`:

- Mỗi dòng chữ cần xuất hiện trên ảnh phải được trích dẫn nguyên văn (đặt trong dấu ngoặc kép), viết
  đúng chính tả và đầy đủ dấu tiếng Việt (ă, â, ê, ô, ơ, ư, đ, và đủ 5 dấu thanh) — không rút gọn,
  không viết tắt, không bỏ dấu để prompt ngắn gọn hơn.
- Không tự ý dịch/diễn giải lại nội dung chữ sang cách viết khác khi đưa vào prompt — giữ nguyên y hệt
  câu chữ đã chốt ở phần caption/tiêu đề/các mục.

## Logo — KHÔNG tự vẽ nữa

Trước đây prompt yêu cầu Gemini tự vẽ lại logo (vương miện + "TIARA EDU") — hay bị méo/sai chi tiết.
**Từ giờ KHÔNG vẽ logo trong prompt nữa.** Hệ thống tự dán đè file logo THẬT (cố định, không đổi) lên
mỗi ảnh sau khi tạo xong, xem `overlayLogo()` trong `lib.mjs` và file `assets/logo/tiara-logo.png`.
Mọi prompt chỉ cần ghi 1 câu: chừa trống 1 khoảng nhỏ sạch sẽ ở góc dưới bên trái ảnh (không đặt chữ
hay chi tiết đồ hoạ đè lên đó) — không mô tả logo trông như thế nào, không nhắc đến vương miện/"Tiara".

## Chi tiết trang trí nhỏ (không bắt buộc)

Một dấu sao 4 cánh nhỏ (✦) màu nhạt, đặt ở 1 góc còn trống (thường là góc dưới bên phải) — chi tiết
trang trí tinh tế hay lặp lại, có thể thêm vào prompt nếu bố cục còn khoảng trống hợp lý, không bắt
buộc phải có ở mọi ảnh.

## Vì sao làm vậy

Đây là trang công ty, mục tiêu là nội dung được LƯU LẠI hoặc CHIA SẺ vì hữu ích, không phải chỉ lướt
qua — nên ảnh cần đủ thông tin thật (checklist/grid) chứ không chỉ đẹp mà rỗng, đồng thời vẫn phải có
chiều sâu ánh sáng thật để không bị nhận ra là "ảnh AI đại trà" phẳng lì.
