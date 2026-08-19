# Kho ảnh nền

## Có gì ở đây

| Thư mục | Số ảnh | Khổ | Dùng cho |
|---|---|---|---|
| `bai-viet/` | 13 | 1080×1350 (4:5) | Ảnh bài đăng dạng poster |
| `clip/` | 14 | 1080×1920 (9:16) | Nền phía sau thẻ chữ Clip |

Nguồn: bộ ảnh thiết kế Âu Dương cung cấp (file Canva 30 trang). Đã cắt sẵn về đúng khổ đăng và nén JPEG chất lượng cao — **3,4 MB cho cả 27 ảnh**, thay vì ~50 MB nếu để nguyên PNG gốc.

## Vì sao chia hai nhóm

Ảnh gốc có ba kích thước. 14 tấm khổ ngang 940×788 nếu cắt sang khổ dọc thì chỉ còn 630×788, phải phóng to 1,7 lần → nhoè thấy rõ trên feed. Nhưng nền Clip vốn bị làm mờ `gblur` và bị thẻ chữ phủ gần hết, nên mờ hay nét không ai nhận ra.

Vậy: **14 tấm ngang → nền Clip · 13 tấm vuông và dọc (nét hơn) → ảnh Bài viết.**

## "Template" là gì

Không có file template Canva nào. Giao diện ảnh bài đăng do đúng ba thứ quyết định:

1. Ảnh nền trong thư mục này
2. `backgrounds.json` — cỡ chữ, vị trí, độ đậm đổ bóng, vị trí logo
3. Đoạn code ghép ảnh trong `lib.mjs`

Quy tắc dựng một ảnh Bài viết:

```
ảnh nền (đã đúng khổ)
  → đổ bóng từ dưới lên   (để chữ luôn đọc được)
  → đổ bóng nhẹ mép trên  (để logo trắng không chìm khi nền sáng)
  → ghép HOOK, chữ trắng, căn trái, nằm phần dưới
  → dán logo trắng góc trên trái
```

Đổi giao diện = sửa số trong `backgrounds.json`. Không phải vào Canva thiết kế lại.

## Vì sao ghép chữ bằng code chứ không để AI vẽ

Mọi model tạo ảnh hiện nay đều hay sai dấu và sai chính tả khi vẽ chữ tiếng Việt vào ảnh. Ghép bằng font thật thì không bao giờ sai. Đổi lại phải chuẩn bị sẵn kho ảnh nền — chính là thư mục này.

Kèm theo: mỗi bài Bài viết bớt được một lệnh gọi Gemini, cả tuần bớt khoảng 31 lệnh.

## Thêm ảnh nền mới

1. Ảnh **không được có sẵn chữ**.
2. Cho Bài viết: nên là ảnh gốc từ 1400px trở lên, cắt về 1080×1350.
   Cho Clip: kích thước nào cũng được, sẽ bị làm mờ.
3. Bỏ file vào đúng thư mục, thêm tên file vào `backgrounds.json`.

**Tránh ảnh nền trơn không có chi tiết** (giấy, tường phẳng) — khi đổ bóng xuống, phần dưới thành mảng xám đục và bố cục bị lệch. Ba tấm loại này đã bị loại khỏi bộ.

**Tránh ảnh quá nhiều chi tiết vụn ở nửa dưới** — chỗ đó là nơi đặt hook.
