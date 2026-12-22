# Uranus Scan – Phần mềm chấm trắc nghiệm

Web app (PWA) chấm phiếu **URANUS QUIZ FORM** bằng camera điện thoại. Nhận diện phiếu chạy hoàn toàn trên máy (JavaScript thuần, không cần mạng). Máy chủ Vercel dùng cho mã Key, gom kết quả, gửi email và sao lưu.

- Web: https://uranus-cham.vercel.app
- © 2026 • Designed & developed by Khoaanhh

## Tính năng

- **Quét chấm offline:** tự chụp khi thấy đủ 6 ô định vị, bíp/rung, chịu được nghiêng, đổ bóng, cong giấy, phiếu lộn ngược; lọc watermark đỏ; gắn cờ tô nhiều ô / bỏ trống / không chắc.
- **Key:** quét phiếu đáp án hoặc gõ tay; nhiều mã đề hoặc dùng chung 1 Key (công tắc "Dùng mã đề").
- **Bảng điểm:** xếp theo SBD, cảnh báo cần xem lại (kèm lý do), sửa tay, hỏi khi quét trùng SBD, ảnh vùng họ tên.
- **Biên bản:** thống kê, phổ điểm, xếp loại, phân tích câu (độ khó, độ phân biệt, KR‑20, tách theo mã đề), nhận xét tự động, in PDF.
- **Excel** theo tông đỏ đô: Bảng điểm, Báo cáo, Phân tích câu.
- **Mã Key 6 ký tự:** chia sẻ Key cho giáo viên khác, cập nhật Key, gửi/gom kết quả, ngừng chia sẻ.
- **Nhân sự + email:** chọn người chấm (bắt buộc trước khi quét), **Hoàn tất & gửi** email báo cáo kèm Excel.
- **Sao lưu lên kho riêng tư** theo email người chấm; khôi phục bằng mã 6 số gửi về email.
- **Giám sát:** tự gửi email khi web lỗi (ghi rõ người dùng, bài, màn hình, phiên bản); báo cáo kiểm tra web 8:00 mỗi sáng.
- **Bền:** không tự tải lại khi có bản mới, thử lại + hàng đợi khi mạng chập chờn, cảnh báo bộ nhớ.

## Cấu trúc

```
src/omr/          Lõi nhận diện phiếu (dùng chung cho Web Worker và test Node)
src/templates/    Toạ độ bubble của mẫu phiếu (JSON)
src/pages/        Từng màn hình: home, exam, scan, results, report, settings, staff
src/ui.ts         Tiện ích giao diện dùng chung
src/net.ts        Gọi máy chủ: timeout, thử lại, hàng đợi gửi lại
src/share.ts      Mã Key, gửi/gom kết quả
src/cloud.ts      Sao lưu / khôi phục từ kho
src/errors.ts     Tự báo lỗi
src/grading.ts    Chấm điểm, thống kê, nhận xét
src/export.ts     Xuất Excel có định dạng
src/db.ts         IndexedDB, nhân sự, sao lưu file
api/              Hàm máy chủ Vercel: key, results, send-report, backup, report-error, daily-report, cleanup
tests/            Test nhận diện (ảnh mẫu) + test máy chủ (kho và Gmail giả lập)
tools/            Hiệu chỉnh template, đo độ chính xác, tạo Excel mẫu
```

## Chạy trên máy

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 52 test: nhận diện + máy chủ
npm run typecheck
npm run accuracy -- tests/fixtures   # báo cáo độ chính xác nhận diện
npm run build
```

Thêm ảnh phiếu thật vào `tests/fixtures/ten.jpg` kèm `ten.expected.json` (`{"sbd","code","answers":[40 phần tử]}`, `""` = bỏ trống, `"*"` = tô nhiều ô).

## Triển khai (Vercel)

Vercel tự build mỗi lần đẩy lên nhánh `main`, chạy `npm test && npm run build` (test hỏng thì giữ bản cũ). Cần:

| Cấu hình | Mục đích |
|---|---|
| Kho Blob riêng tư (`uranus-cham-blob`) gắn vào project | Mã Key, kết quả, sao lưu, nhật ký lỗi (tự tạo biến `BLOB_*`) |
| `GMAIL_USER` | Gmail gửi đi (vd. khoana.physic.ta.uranus@gmail.com) |
| `GMAIL_APP_PASSWORD` (Secret) | Mật khẩu ứng dụng 16 ký tự của Gmail trên (cần bật xác minh 2 bước) |
| `ADMIN_EMAIL` (tuỳ chọn) | Nhận thư báo lỗi và báo cáo sáng; mặc định = `GMAIL_USER` |

Lịch tự động (`vercel.json`): dọn kho 3:17 sáng (xoá mã không dùng 90 ngày, nhật ký quá 30 ngày), báo cáo kiểm tra 8:00 sáng (giờ VN).
