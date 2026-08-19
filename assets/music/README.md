# Nhạc nền cho Clip

## Đang có gì

5 bài lấy từ **Meta Sound Collection** (`facebook.com/sound`) — nhạc đã được Meta cấp phép sẵn cho Page, **không bao giờ bị Rights Manager gắn cờ bản quyền**. Tất cả đều không lời.

| File | Nhóm | Nhạc vào từ giây | Dùng được |
|---|---|---|---|
| `breaking-news.m4a` | thời sự | 0 | 62s |
| `peace.m4a` | chung | 11 | 55s |
| `everything.m4a` | chung | 12 | 46s |
| `wings.m4a` | chung | 1 | 57s |
| `the-sea.m4a` | chung | 0 | 61s |

Định dạng gốc Meta trả về là `.mp4` (chỉ có tiếng, không hình). Đã đổi vỏ sang `.m4a` bằng `-c:a copy` — **không nén lại, không mất chất lượng**, chỉ để khớp bộ lọc đuôi file trong `lib.mjs`.

## Nhóm nhạc

| Nhóm | Dùng khi nào |
|---|---|
| `thoi-su` | Clip thông báo / tin nóng / mốc thời gian quan trọng — khi thẻ chữ có `importantAnnouncement = true` (cùng lúc nền đổi sang đỏ burgundy) |
| `chung` | Mọi clip còn lại |

Nhóm không có bài nào thì tự rơi về `chung`.

## Vì sao cần `batDau`

Nhiều bài có đoạn dạo đầu rất nhẹ — nếu luôn cắt từ giây 0 thì clip 15–20 giây gần như không nghe thấy nhạc. Nhưng mỗi bài một kiểu: Peace và Everything mất 11–12 giây mới vào, còn Breaking News vào thẳng. Cắt cứng một con số cho mọi bài đều sai.

`batDau` là điểm nhạc thật sự vào, đo bằng cách tìm giây đầu tiên mà âm lượng đạt trong khoảng 6 dB so với mức trung bình của cả bài và giữ được ít nhất 3 giây.

## Thêm bài mới

1. Vào `facebook.com/sound`, lọc **Vocals: Instrumental** · **Duration: 2 phút trở lên** · Mood: Calm / Hopeful / Inspirational.
2. Tải về, bỏ file vào thư mục này.
3. Chạy `npm run do-nhac` — lệnh này tự đổi vỏ sang `.m4a`, dò `batDau`/`keoDai`, và cập nhật `music.json`.
4. Mở `music.json` gán `nhom` cho bài mới nếu muốn (mặc định là `chung`).

## Không được làm

**Không dùng nhạc thương mại** (nhạc tải từ NhacCuaTui, Zing, YouTube, hay bất kỳ bản ghi phát hành thương mại nào). Trên Page doanh nghiệp, Meta siết chặt hơn hẳn tài khoản cá nhân — clip sẽ bị tắt tiếng, chặn theo quốc gia, hoặc bóp reach, **và xảy ra âm thầm không báo gì**.

**Không để file chất lượng thấp lẫn vào đây.** Hệ thống chọn ngẫu nhiên trong thư mục, nên chỉ cần một file tệ là một phần số clip sẽ tệ theo, rất khó truy ra nguyên nhân. (File `ambient-placeholder.mp3` cũ chỉ có 32 kbps — đó là lý do âm thanh clip trước đây nghe đục và rè. Đã bỏ.)
