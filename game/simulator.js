// ===============================================================
//  Simulator: giả lập bình luận / quà / spam để test không cần live
// ===============================================================
import { performance } from 'node:perf_hooks';

const FAKE_USERS = ['Lan Anh', 'Minh Tuấn', 'Hoàng Nam', 'Thu Trang', 'Quốc Bảo', 'Ngọc Hân', 'Đức Huy', 'Mai Phương', 'Gia Bảo', 'Khánh Linh'];
// Lệnh viết đủ kiểu: có dấu, không dấu, hoa thường, dấu câu, emoji
const SPAM_TEXTS = [
  'cho chó ăn', 'Cho Chó Ăn', 'CHO CHÓ ĂN!!!', 'cho cho an', 'cho chó ăn 🐶',
  'mèo dậy', 'MEO DAY', 'mèo ngủ', 'meo ngu.', 'mèo ăn', 'Mèo Ăn 😋',
];
const GIFT_NAMES = { small: 'Hoa hồng', medium: 'Bánh donut', large: 'Vũ trụ' };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Tạo user giả từ username nhập trên dashboard
export function simUser(username) {
  const raw = String(username || '').trim().replace(/^@/, '').slice(0, 40) || 'tester';
  return { id: raw, name: raw, avatar: '' };
}

// Quà giả lập theo tầng: giá trị bằng đúng ngưỡng trong config (test biên)
export function simGift(cfg, { tier, coins, count, giftName } = {}) {
  const n = Math.max(1, Math.floor(Number(count)) || 1);
  if (Number(coins) > 0) return { name: giftName || 'Quà thử', count: n, coins: Math.floor(Number(coins)) };
  const unit = { small: cfg.gifts.smallMin, medium: cfg.gifts.mediumMin, large: cfg.gifts.largeMin }[tier] || cfg.gifts.smallMin;
  return { name: giftName || GIFT_NAMES[tier] || 'Quà thử', count: n, coins: Math.max(1, unit) * n };
}

// Spam test: `total` lệnh ngẫu nhiên từ `userCount` user giả, rải đều trong `durationMs`
export function runSpamTest(engine, { total = 50, userCount = 10, durationMs = 5000, broadcastCount = () => 0 } = {}) {
  return new Promise((resolve) => {
    const users = FAKE_USERS.slice(0, userCount).map((name, i) => ({ id: `spam_user_${i + 1}`, name, avatar: '' }));
    const out = { sent: 0, accepted: 0, rejected: {}, acceptedByCommand: {}, maxHandleMs: 0, avgHandleMs: 0 };
    let totalMs = 0;
    const startBroadcasts = broadcastCount();
    const started = Date.now();

    // Đo độ trễ vòng lặp sự kiện (event loop lag) trong lúc spam
    let maxLag = 0;
    let last = performance.now();
    const lagTimer = setInterval(() => {
      const t = performance.now();
      maxLag = Math.max(maxLag, t - last - 20);
      last = t;
    }, 20);

    const times = Array.from({ length: total }, () => Math.random() * durationMs);
    for (const t of times) {
      setTimeout(() => {
        const user = pick(users);
        const text = pick(SPAM_TEXTS);
        const t0 = performance.now();
        const r = engine.handleChat(user, text);
        const dt = performance.now() - t0;
        totalMs += dt;
        out.maxHandleMs = Math.max(out.maxHandleMs, dt);
        out.sent += 1;
        if (r.accepted) {
          out.accepted += 1;
          out.acceptedByCommand[r.command] = (out.acceptedByCommand[r.command] || 0) + 1;
        } else out.rejected[r.reason] = (out.rejected[r.reason] || 0) + 1;
      }, t);
    }

    setTimeout(() => {
      clearInterval(lagTimer);
      const elapsed = Date.now() - started;
      const broadcasts = broadcastCount() - startBroadcasts;
      resolve({
        ...out,
        avgHandleMs: +(totalMs / Math.max(1, out.sent)).toFixed(3),
        maxHandleMs: +out.maxHandleMs.toFixed(3),
        maxEventLoopLagMs: +maxLag.toFixed(1),
        broadcasts,
        broadcastsPerSecond: +(broadcasts / (elapsed / 1000)).toFixed(1),
        elapsedMs: elapsed,
      });
    }, durationMs + 300);
  });
}
