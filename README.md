# Uranus Chấm Trắc Nghiệm (OMR offline)

Web app chấm phiếu **URANUS QUIZ FORM** bằng camera điện thoại. Toàn bộ xử lý ảnh chạy trên máy (JavaScript thuần, không cần server, không cần mạng sau lần mở đầu). Dung lượng app khoảng 360 KB.

## Cách dùng (3 bước)
1. **Tạo bài kiểm tra** → **Quét Key**: tô 1 phiếu làm đáp án, đưa vào camera, kiểm tra lại rồi bấm *Lưu Key*. Đề có nhiều mã đề thì quét mỗi mã đề 1 Key.
2. **Quét bài**: đưa từng phiếu vào khung. App tự chụp khi thấy đủ 6 ô vuông đen và tay giữ yên, kêu *bíp* rồi hiện SBD và điểm. Rút phiếu ra, đưa phiếu tiếp theo vào.
   - Bíp 1 tiếng, viền xanh: bài ổn. Bíp 2 tiếng, viền vàng: bài cần xem lại. Viền xanh dương: phiếu này đã quét rồi.
3. **Bảng điểm & Báo cáo**: xếp theo SBD, đánh dấu ⚠ bài cần xem lại (bấm vào để sửa). *Xuất Excel* tạo 3 sheet: Bảng điểm, Báo cáo, Phân tích câu hỏi. *Biên bản* có thống kê, phổ điểm, lời nhận xét tự động (sửa được) và nút 🖨 để in hoặc lưu PDF.

Mẹo chụp: đủ sáng, phiếu nằm phẳng, chiếm phần lớn khung hình. Tô bằng bút chì hoặc bút bi xanh/đen. **Không dùng bút đỏ** vì app lọc màu đỏ để bỏ watermark.

## Chạy trên máy tính
```bash
npm install
npm run dev        # mở http://localhost:5173
npm test           # test nhận diện trên bộ ảnh tests/fixtures
npm run accuracy -- tests/fixtures   # báo cáo độ chính xác chi tiết
npm run build      # tạo thư mục dist/ để đưa lên mạng
```

## Đưa lên điện thoại (cần HTTPS thì mới mở được camera)

### Cách 1: nhanh nhất, khuyên dùng — Netlify Drop (miễn phí)
1. Mở https://app.netlify.com/drop trên máy tính, đăng nhập miễn phí.
2. Kéo thả **thư mục `dist`** (hoặc giải nén file `uranus-omr-dist.zip` rồi kéo thư mục đó) vào trang.
3. Nhận link dạng `https://ten-ngau-nhien.netlify.app`, mở bằng **Safari** (iPhone) hoặc **Chrome** (Android).
4. Cài ra màn hình chính: Safari → nút Chia sẻ → *Thêm vào MH chính*; Chrome → ⋮ → *Cài đặt ứng dụng*. Từ đó dùng được cả khi không có mạng.

(Cũng có thể dùng GitHub Pages hoặc Vercel, vì app là file tĩnh và đã cấu hình `base: './'`.)

### Cách 2: thử trong mạng LAN khi đang sửa code
iPhone chặn camera trên `http://192.168...`, nên cần HTTPS:
- **Dễ nhất:** chạy `npm run dev`, rồi ở cửa sổ khác chạy `npx cloudflared tunnel --url http://localhost:5173`. Lệnh này in ra link `https://....trycloudflare.com`, mở link đó trên điện thoại.
- **Hoàn toàn trong LAN:** cài [mkcert](https://github.com/FiloSottile/mkcert), chạy `mkcert -install && mkcert 192.168.1.10` (thay bằng IP máy tính), thêm vào `vite.config.ts`:
  `server: { host: true, https: { key: fs.readFileSync('192.168.1.10-key.pem'), cert: fs.readFileSync('192.168.1.10.pem') } }`.
  Trên iPhone, cài file `rootCA.pem` (lấy đường dẫn bằng `mkcert -CAROOT`) rồi bật tin cậy tại Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận.

## Thêm ảnh thật vào bộ test
Chép ảnh vào `tests/fixtures/ten_anh.jpg`, kèm file `ten_anh.expected.json`:
```json
{ "sbd": "123456", "code": "101", "answers": ["A","B","","*","C", "... đủ 40 phần tử"] }
```
(`""` = bỏ trống, `"*"` = tô nhiều ô). Chạy `npm test`. Một câu sai mà không bị gắn cờ "cần xem lại" sẽ làm test báo lỗi.
Trang **Cài đặt → Kiểm tra nhận diện** trong app hiển thị ảnh sau khi nắn phẳng, khung từng ô và độ đậm (%) để soi từng phiếu.

## Kiến trúc
```
src/omr/core.ts      lõi nhận diện (dùng chung cho Worker và Node test)
src/omr/worker.ts    chạy nhận diện trong Web Worker để giao diện không bị đứng
src/omr/client.ts    gọi Worker, cắt ảnh vùng Họ tên
src/templates/       tọa độ bubble của mẫu phiếu (JSON) — thêm mẫu khác ở đây
src/main.ts          giao diện (trang chủ, Key, quét, bảng điểm, chi tiết, biên bản, debug)
src/grading.ts       chấm điểm, thống kê, độ khó/độ phân biệt, KR-20, lời nhận xét
src/export.ts        xuất Excel
src/db.ts            IndexedDB, sao lưu/khôi phục JSON
tools/calibrate.ts   đo độ đậm nền của phiếu trắng, ghi vào template
```
Quy trình nhận diện: lấy kênh đỏ (watermark chữ U biến mất) → tìm 6 ô vuông lớn → xác định chiều phiếu bằng các ô nhỏ (đọc được cả khi phiếu bị lộn ngược) → nắn phẳng 2 nửa trên/dưới riêng (chịu được giấy cong) → chuẩn hóa ánh sáng (khử bóng) → đo độ đậm từng ô, trừ độ đậm của chữ số in sẵn → ngưỡng thích nghi (Otsu) → quyết định đáp án và gắn cờ tô nhiều ô, bỏ trống, không chắc.
