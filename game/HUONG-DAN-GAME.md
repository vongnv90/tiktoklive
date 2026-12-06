# Game live "Mèo Boss vs Chó Ngố": hướng dẫn nhanh

Chạy `npm start` như bình thường (cần Node 20 trở lên), sau đó mở:

| Trang | Địa chỉ |
|---|---|
| Overlay game (dùng cho OBS / LIVE Studio) | http://localhost:3000/game/overlay.html |
| Bảng điều khiển game + simulator | http://localhost:3000/game/dashboard.html |
| Dashboard và overlay cũ (vẫn giữ nguyên) | http://localhost:3000 và http://localhost:3000/overlay.html |

**OBS:** thêm nguồn Browser, URL là overlay game, Width 720 × Height 1280 (hoặc 1080 × 1920, khung tự co giãn). Nền trong suốt.

Tham số thêm trên URL của overlay:
- `?bg=kitchen`: dùng nền bếp.
- `?sound=0`: tắt hẳn âm thanh của overlay đó.
- `?images=0`: dùng nhân vật vẽ sẵn (SVG) thay cho ảnh.
- `?preview=1`: xem thử trên trình duyệt. Không dùng tham số này trong OBS.

## Cách chơi

| Bình luận (có dấu hay không dấu, viết hoa hay thường đều được) | Tác dụng | Hồi chiêu |
|---|---|---|
| `cho chó ăn` | Chó tiến 1 bước. Tới đĩa cá khi mèo đang ngủ thì trộm được cá | 3 giây |
| `mèo ngủ` | Mèo ngủ lại | 5 giây |
| `mèo dậy` | Mèo hé một mắt trong 4 giây. Lúc này "cho chó ăn" bị chặn: chó đứng hình và lùi 1 bước | 5 giây |
| `mèo ăn` | Mèo +10 độ no | 5 giây |
| `bắt chuột` | Chỉ có tác dụng khi đang có sự kiện "Chuột chạy qua" | — |

Mỗi người chỉ được tính 1 lệnh trong 2 giây. Lệnh gửi lúc đang hồi chiêu bị bỏ qua và không báo gì.

Quà tặng được xếp tầng theo **tổng xu của cả combo**:
- 1–9 xu: chó được ném miếng cá.
- 10–99 xu: chó cuỗm cả con cá chạy vòng, mèo đuổi theo.
- Từ 100 xu: Boss nổi giận, có pháo giấy, tên người tặng hiện to giữa màn hình.

Mọi con số trên đều chỉnh được trong config.

## Cấu hình

- Sửa nhanh trên dashboard (mục *Cấu hình nhanh*, hoặc *Cấu hình nâng cao* để sửa toàn bộ JSON). Bấm Lưu là ghi vào `game/config.json` và có hiệu lực ngay, không cần khởi động lại.
- Cũng có thể sửa tay `game/config.json` rồi khởi động lại server. Thời gian tính bằng mili giây (1000 = 1 giây).
- Nếu `config.json` thiếu khoá nào thì game lấy giá trị từ `config.default.json`. Nếu file bị lỗi cú pháp, game tạm dùng cấu hình mặc định và giữ nguyên file để bạn sửa. **Không sửa `config.default.json`.**

## Thay ảnh nhân vật

Thả ảnh vào `public/game/assets/` với đúng các tên sau:
- Mèo: `cat-sleeping.png`, `cat-one-eye.png`, `cat-awake.png`, `cat-angry.png`, `cat-chasing.png`, `cat-eating.png`
- Chó: `dog-sitting.png`, `dog-sneaking.png`, `dog-frozen.png`, `dog-eating.png`, `dog-running.png`, `dog-begging.png`
- Khác: `fish-plate.png`, `cushion.png`

Sau khi thả ảnh, refresh nguồn Browser trong OBS (chuột phải → Refresh). Tư thế nào chưa có ảnh thì game tự dùng hình vẽ SVG.

Ảnh có thể là PNG trong suốt, hoặc ảnh có **nền một màu** (ví dụ nền kem). Với ảnh có nền màu, overlay tự xoá nền và tự cắt lề ngay khi tải trang. File gốc của bạn không bị sửa. Các chỉnh trong `config.json` → `overlay`:

| Khoá | Dùng khi |
|---|---|
| `imageProcessing.tolerance` | Còn sót nền thì tăng, nhân vật bị ăn mất viền thì giảm |
| `imageProcessing.perFile` | Chỉnh riêng từng ảnh. Ví dụ đĩa trắng trên nền kem đang đặt `"fish-plate.png": { "tolerance": 8 }` |
| `catPosesWithCushion` | Liệt kê các tư thế mèo mà ảnh đã vẽ sẵn cái đệm, để `cushion.png` được ẩn đi (tránh 2 cái đệm) |
| `imageFacing` | Hướng mặt (`left`/`right`) của `dog-running.png` và `cat-chasing.png`, để lật đúng chiều khi chạy vòng |
| `layout` | Vị trí và kích thước khung của mèo, đĩa cá, đệm. `x` = tâm ngang, `y` = đáy, tính theo khung 720×1280 |
| `dogPath` | Vị trí chân chó ở bước đầu và bước cuối |
| `leveling.accessories[].image` | Vị trí phụ kiện (nơ, cà vạt, kính) khi chó dùng ảnh thật |

## Âm thanh

Overlay phát 3 lớp âm thanh: nhạc nền, hiệu ứng và giọng đọc. Vì tiếng phát từ chính trang overlay nên OBS / LIVE Studio thu được. Trong Browser Source của OBS, tick **Control audio via OBS** để tiếng đi thẳng vào stream.

Thả file vào `public/game/assets/audio/` với đúng các tên sau:

| File | Khi nào phát |
|---|---|
| `bgm.mp3` | Nhạc nền, lặp liên tục ở âm lượng thấp (mặc định 15%) |
| `dog-step.mp3` | Chó rón rén tiến 1 bước |
| `cat-meow.mp3` | Mèo hé một mắt / thức dậy |
| `dog-whimper.mp3` | Chó bị bắt quả tang, đứng hình |
| `eat.mp3` | Chó ăn cá (trộm thành công, được ném cá, ăn no) |
| `coin-small.mp3` | Quà nhỏ |
| `chase.mp3` | Quà vừa (chó chạy, mèo đuổi), nên dài 3–5 giây |
| `fanfare.mp3` | Quà lớn (mèo nổi giận, pháo giấy) |
| `levelup.mp3` | Đạt mục tiêu xu / chó lên cấp |
| `event.mp3` | Sự kiện ngẫu nhiên bắt đầu |

- Game cũng đọc file trong `public/game/audio/`. Nếu cùng một tên file có ở cả hai thư mục thì dùng file trong `public/game/assets/audio/`.
- Thư mục trống hoặc thiếu file nào thì game vẫn chạy, chỉ thiếu tiếng đó. Dashboard liệt kê các file còn thiếu và cảnh báo riêng nếu thiếu nhạc nền.
- Thả file mới vào thì bấm **Nạp lại file âm thanh** trên dashboard (hoặc refresh overlay trong OBS).
- **Chỉ dùng nhạc không bản quyền** (royalty-free / Creative Commons), nếu không TikTok có thể tắt tiếng buổi live.

Trên dashboard, thẻ **Âm thanh** có:
- **Âm thanh: BẬT/TẮT**: tắt toàn bộ âm thanh của mọi overlay (game vẫn chạy).
- **Bật âm thanh**: khung xem trước trên dashboard mặc định im lặng để tiếng không bị trùng với OBS. Bấm nút này để nghe thử ngay trên dashboard, đồng thời nhắc mọi overlay thử mở tiếng lại.
- Thanh trượt âm lượng nhạc nền / hiệu ứng / giọng đọc, mức nhạc nền khi nhỏ lại, tốc độ và cao độ giọng đọc. Thả tay là lưu vào `game/config.json` và overlay áp dụng ngay.
- **Thử giọng đọc**: mọi overlay đọc một câu thử.
- Danh sách overlay đang mở: phát được hay bị chặn, nhạc nền, số hiệu ứng đã nạp, giọng đọc đang dùng.

Cách game xử lý:
- Khi có giọng đọc hoặc hiệu ứng lớn (`fanfare`, `levelup`), nhạc nền tự nhỏ lại rồi trở về mức cũ (ducking).
- Chống chồng tiếng: cùng một hiệu ứng không phát quá 1 lần/giây. Tối đa 3 hiệu ứng cùng lúc; hiệu ứng mới chỉ được chen vào nếu quan trọng hơn tiếng kém nhất đang phát (quà lớn > quà vừa > quà nhỏ > lệnh thường).
- Giọng đọc dùng giọng có sẵn trong máy (Web Speech API), chọn giọng `vi-VN`. Hàng đợi tối đa 3 câu; câu quan trọng hơn thay câu cũ chưa đọc. Tên người dùng được bỏ emoji, ký tự đặc biệt trước khi đọc.
- Máy không có giọng tiếng Việt: overlay hiện chữ ở cuối màn hình thay cho giọng đọc, dashboard cảnh báo.
- Trình duyệt chặn tự phát tiếng (thường gặp khi mở overlay bằng tab trình duyệt): overlay hiện nút **🔊 Bấm để bật âm thanh**, bấm vào bất kỳ đâu trên trang là được. OBS thường được phép phát tiếng sẵn; nếu vẫn bị chặn thì chuột phải vào nguồn → **Interact** → bấm nút 🔊.

Các thông số nằm trong `game/config.json` → `audio`: `enabled`, `bgmVolume`, `sfxVolume`, `ttsVolume`, `duckRatio`, `sfxMinGapMs`, `maxConcurrentSfx`, tên file và mức ưu tiên từng hiệu ứng (`sfx`), câu đọc và mức ưu tiên (`tts.messages`), `tts.rate`, `tts.pitch`, `tts.voiceName` (để trống = tự chọn theo `tts.lang`). Đặt `synthFallback: true` nếu muốn nghe tiếng bíp thay cho file còn thiếu trong lúc thử.

## Dữ liệu lưu bền

`game/save.json` lưu cấp chó, tổng số cá đã trộm và top người tặng quà mọi thời đại. File được ghi sau 2 giây kể từ thay đổi cuối, và ghi ngay khi tắt server bằng Ctrl+C.

Nếu file bị hỏng, game đổi tên nó thành `save.corrupt-….json` rồi tạo file mới. Muốn chơi lại từ cấp 1 thì tắt server, xoá `save.json` rồi chạy lại. Nút "Reset buổi live" chỉ xoá số liệu của buổi live hiện tại.

## Quà combo

Thư viện `tiktok-live-connector` phát một event cho mỗi lần combo nhảy số. `server.js` đã bỏ qua các event giữa combo (`giftType === 1` và chưa `repeatEnd`). Game chỉ nhận 1 event khi combo kết thúc, với tổng xu = giá 1 món × số lượng, nên hiệu ứng chỉ chạy 1 lần cho mỗi combo.
