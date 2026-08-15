# Nhạc nền cho Clip "chạy chữ"

Bỏ vào thư mục này 1 file nhạc **không lời** (.mp3, .wav, hoặc .m4a) — `daily-publish.mjs` sẽ tự
dùng file đó cho toàn bộ 14 Clip trong tuần (lặp/cắt cho vừa thời lượng từng clip, tự fade out ở
cuối). Nếu bỏ nhiều hơn 1 file, script tự chọn ngẫu nhiên trong số đó mỗi lần dựng Clip.

**Hiện tại đang có sẵn `ambient-placeholder.mp3`** — 1 bản nhạc đệm nhẹ do code tự tạo bằng ffmpeg
(không phải nhạc có sẵn, không lo bản quyền) để hệ thống chạy được ngay, không phải chờ ai tải nhạc.
Âm thanh chỉ ở mức đệm nền đơn giản — thay bằng nhạc thật bất cứ lúc nào theo hướng dẫn dưới đây.

## Muốn đổi sang nhạc thật (nhạc trending của Meta)

Meta Sound Collection **không có API** — chỉ dùng được qua giao diện Business Suite, không có cách
nào để code tự động lấy nhạc từ đó, kể cả nhạc trending. Nên phần này **bắt buộc phải làm tay** khi
nào Âu Dương muốn nâng cấp:

1. Vào **Meta Business Suite** → chọn Page → mở trình tạo **Reel** (hoặc mục "Sáng tạo" → "Sound
   Collection") → lọc mục **"Trending"/"Phổ biến"** → lọc tiếp "Không lời".
2. Tải bản muốn dùng về máy.
3. Vào repo trên GitHub → thư mục `assets/music/` → xoá `ambient-placeholder.mp3` (hoặc để nguyên
   cũng được, không ảnh hưởng) → "Add file" → "Upload files" → kéo thả file mới vào → Commit.

Không cần sửa code — lần chạy Clip tiếp theo tự nhận file mới. **Đổi mỗi tuần 1 lần** (đã chốt), dùng
chung 1 bản cho cả 14 Clip trong tuần đó.

Nếu thư mục này trống hẳn (không còn file nào), `daily-publish.mjs` vẫn chạy bình thường (Clip sẽ
không có nhạc nền, chỉ có giọng đọc nếu slot đó thuộc nhóm có giọng đọc, hoặc hoàn toàn im lặng nếu
không) — không phải lỗi, chỉ là chưa có nhạc.
