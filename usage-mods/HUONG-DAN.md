# Bộ mod tiết kiệm usage cho Claude Code

Trong thư mục này có 5 plugin cho Claude Code: 3 mod giúp usage của bạn dùng được lâu hơn, cùng với `/mods` để bật tắt
từng mod và `/savings` để xem các mod đã tiết kiệm được bao nhiêu.

## Mỗi mod làm gì

- **Read Router** (`read-router`): khi Claude đọc một file dài (trên khoảng 2.000 token) hoặc nhận kết quả lớn từ
  một connector (trên khoảng 4.000 token), Haiku sẽ đọc trước. Claude chỉ nhận bản ghi chú kèm số dòng và đường dẫn
  tới bản đầy đủ, nên đoạn văn bản dài không nằm lại trong cuộc chat để bị đọc lại ở mỗi tin nhắn. Lệnh:
  `/read-router` (thêm `full`, `off`, `on`, `off everywhere`, `haiku`, `sonnet` hoặc `pane`).
- **Sub-agent Router** (`subagent-router`): trước khi một sub-agent (trợ lý phụ) bắt đầu, một model đọc việc của nó
  rồi chọn model phù hợp: việc đơn giản chạy bằng Haiku, việc thường ngày chạy bằng Sonnet, việc khó vẫn chạy bằng model chính.
  Model chấm việc mặc định là Sonnet. Nếu muốn rẻ hơn khoảng 20 lần thì bạn đổi sang Haiku bằng lệnh
  `/subagent-router haiku` hoặc qua cài đặt `judgeModel`. Model của cuộc chat chính không bao giờ bị đổi. Lệnh:
  `/subagent-router` (thêm `pane`, `off`, `on`, `sonnet` hoặc `haiku`).
- **Effort Optimizer** (`effort-optimizer`): Haiku đọc từng tin nhắn bạn gửi, cùng câu trả lời gần nhất của Claude, rồi
  đề xuất mức effort (mức độ Claude tự làm và kiểm tra) phù hợp. Một hộp thoại hiện ra để bạn chọn Đổi (Switch) hoặc
  Giữ (Keep); chọn Đổi thì Claude Code đổi effort thật, rồi tin nhắn của bạn mới được gửi đi. Lệnh: `/effort-optimizer`
  (thêm `suggest`, `auto`, `off`, `on` hoặc `restore`).
- **Mods** (`mods`): gõ `/mods` để mở bảng liệt kê mọi mod đã cài trên máy, mỗi mod có một nút Bật/Tắt.
- **Savings** (`savings`): gõ `/savings` để xem hôm nay và trong cuộc chat này các mod đã tiết kiệm bao nhiêu token,
  các model phụ tốn bao nhiêu, và cuộc chat hiện đang lớn cỡ nào.

Mọi con số bằng đô la chỉ là ước tính theo giá niêm yết, không phải hóa đơn thật của bạn.

## Dùng được ở đâu

Các mod chỉ chạy trong Claude Code: cửa sổ terminal, tab Code trong ứng dụng Claude trên máy tính, và VS Code.
Chúng không chạy trong ứng dụng chat Claude thông thường hay trong Cowork.

## Cần gì

Bạn cần Claude Code bản 2.1.287 trở lên nếu dùng terminal, hoặc bản 2.1.286 trở lên nếu dùng ứng dụng Claude trên máy tính.

## Cài đặt

Cách dễ nhất là mở thư mục `usage-mods` (sau khi giải nén) trong Claude Code, rồi nhắn: "Đọc HUONG-DAN.md và cài
các mod này giúp mình". Claude sẽ tự làm các bước bên dưới.

Nếu muốn tự cài, bạn làm theo các bước sau:

1. Giải nén file zip, bạn sẽ có một thư mục tên `usage-mods`.
2. Thêm thư mục đó vào Claude Code (thay đường dẫn bằng chỗ bạn để thư mục):

   ```bash
   claude plugin marketplace add ~/Downloads/usage-mods
   ```

3. Cài từng mod bạn muốn, mỗi mod một dòng:

   ```bash
   claude plugin install read-router@usage-mods
   claude plugin install subagent-router@usage-mods
   claude plugin install effort-optimizer@usage-mods
   claude plugin install mods@usage-mods
   claude plugin install savings@usage-mods
   ```

4. Gõ `/reload-plugins` trong cuộc chat đang mở, hoặc mở một cuộc chat mới.

Cài xong thì cứ để thư mục `usage-mods` ở nguyên chỗ cũ, đừng xóa.

Sau đó gõ `/mods` để xem và bật tắt từng mod, gõ `/savings` để xem đã tiết kiệm được bao nhiêu.

## Giấy phép

MIT, xem file `LICENSE`.
