# LUẬT DỰ ÁN SPOTLIGHT
Game mô phỏng nghệ sĩ, web, màn hình dọc 9:16, tiếng Việt.

KỸ THUẬT
- React + TypeScript + Vite + Tailwind. Server Node.js. Đăng nhập, dữ liệu (Postgres) và ảnh ở Supabase. Không dùng Firebase.
- Công thức nằm ở src/shared/rules, là hàm thuần, không đọc giờ máy, không gọi mạng.
- Số liệu nằm ở src/data/*.json. Không viết số cân bằng thẳng vào code.
- Thiếu số thì dừng lại và hỏi. Không tự đặt số.

SERVER QUYẾT ĐỊNH
- Trình duyệt chỉ gửi: activityId, skillId, choiceId, scorePercent, idempotencyKey.
- Server tính AP, Cash, Stress, kỹ năng, ADR, trần ngày và xúc xắc.
- Mọi thời gian dùng giờ server. Ngày mới bắt đầu 00:00 Asia/Ho_Chi_Minh.
- 7 tính cách là chỉ số ẩn: chỉ gửi tên và màu, không gửi con số xuống trình duyệt.
- Không gọi AI khi người chơi đang chơi.

GIAO DIỆN
- Khung gốc 390 x 844. Trên máy tính đặt khung dọc ở giữa.
- HUD chỉ có AP, Cash, Stress. Thanh dưới có 5 tab: Home, Activities, Career, Social, Story.
- Vùng chạm tối thiểu 44 px. Hiện chi phí trước khi trừ.
- Mọi chữ trên màn hình là tiếng Việt có dấu.

ĐĂNG NHẬP & TÀI KHOẢN
- Hỗ trợ đăng ký bằng tên đăng nhập, email và mật khẩu (tối thiểu 8 ký tự); đăng nhập bằng một ô "Tên đăng nhập hoặc email" và mật khẩu.
- Tên đăng nhập dài 3 đến 20 ký tự gồm a-z, 0-9 và dấu gạch dưới (_), không phân biệt hoa thường, không trùng, lưu ở bảng public.profiles (user_id khóa chính, username UNIQUE, bật RLS và không tạo policy).
- Đăng ký/đăng nhập mật khẩu đi qua POST /api/auth/register và POST /api/auth/login; server đổi tên đăng nhập sang email, gọi Supabase Auth bằng SUPABASE_PUBLISHABLE_KEY và không dùng khóa sb_secret.
- Không tự lưu mật khẩu vào bảng, không ghi mật khẩu ra log, không bao giờ trả email của người khác.
- Sai tên đăng nhập hay sai mật khẩu đều báo chung: "Tên đăng nhập hoặc mật khẩu không đúng", và giới hạn số lần thử sai liên tiếp.
- Nếu đăng ký xong nhưng chưa lưu được tên đăng nhập thì lần đăng nhập sau hỏi lại tên đăng nhập.
- Giữ code đăng nhập Google nhưng ẩn nút bằng cờ cấu hình (mặc định tắt).

CÁCH LÀM VIỆC
- Chỉ sửa file cần cho việc được giao. Không xóa, không đổi tên file khác.
- Không thêm tính năng ngoài yêu cầu. Không thêm thư viện khi chưa hỏi.
- Xong việc thì báo: file đã sửa, cách thử, điều chưa làm được.
