// ===============================================================
//  TikTok Live tương tác - server
//  Kết nối vào phiên LIVE TikTok, đọc bình luận / quà / like / follow
//  rồi đẩy sang trang điều khiển và trang overlay qua Socket.IO
// ===============================================================
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';
import { setupGame } from './game/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---- Đọc file .env (nếu có) --------------------------------------
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PORT = Number(process.env.PORT) || 3000;
const SIGN_API_KEY = process.env.EULER_API_KEY || undefined;

// ---- Web server --------------------------------------------------
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server);
// Game "Mèo Boss vs Chó Ngố" (thư mục game/, namespace Socket.IO '/game')
const game = setupGame({ app, io, server });

// ---- Trạng thái phiên live ----------------------------------------
let connection = null;
let currentUser = '';
let reconnectTimer = null;
let manualStop = false;

const state = {
  status: 'idle', // idle | connecting | connected | offline | error
  message: '',
  viewers: 0,
  totalLikes: 0,
  diamonds: 0,
  follows: 0,
  likeGoal: Number(process.env.LIKE_GOAL) || 1000,
  topGifters: {}, // uniqueId -> { name, avatar, diamonds }
};

function publicState() {
  const top = Object.values(state.topGifters)
    .sort((a, b) => b.diamonds - a.diamonds)
    .slice(0, 5);
  const { topGifters, ...rest } = state;
  return { ...rest, user: currentUser, topGifters: top };
}
function pushState() {
  io.emit('state', publicState());
}
function setStatus(status, message = '') {
  state.status = status;
  state.message = message;
  console.log(`[${status}] ${message}`);
  pushState();
}

// ---- Chuẩn hoá dữ liệu (thư viện có thể trả về 2 kiểu tên trường) ----
const num = (...vals) => {
  for (const v of vals) if (v !== undefined && v !== null && v !== '' && !isNaN(Number(v))) return Number(v);
  return 0;
};
function normUser(u = {}) {
  return {
    id: u.uniqueId || u.displayId || u.userId || u.id || 'unknown',
    name: u.nickname || u.uniqueId || u.displayId || 'Người xem',
    avatar: u.profilePicture?.urls?.[0] || u.avatarThumb?.urlList?.[0] || '',
  };
}

function emitEvent(type, payload) {
  io.emit('live-event', { type, time: Date.now(), ...payload });
  game.onLiveEvent(type, payload);
}

// Các hàm xử lý sự kiện - dùng chung cho live thật và chế độ thử
const handlers = {
  chat(d) {
    emitEvent('chat', { user: normUser(d.user), comment: d.comment || d.content || '' });
  },
  gift(d) {
    const giftType = num(d.giftDetails?.giftType, d.gift?.type, d.extendedGiftInfo?.type);
    const repeatEnd = Boolean(d.repeatEnd);
    // Quà dạng "combo" (giftType 1) bắn nhiều sự kiện; chỉ tính khi combo kết thúc
    if (giftType === 1 && !repeatEnd) return;
    const user = normUser(d.user);
    const count = num(d.repeatCount, 1) || 1;
    const each = num(d.giftDetails?.diamondCount, d.gift?.diamondCount, d.extendedGiftInfo?.diamond_count);
    const gift = {
      name: d.giftDetails?.giftName || d.gift?.name || d.extendedGiftInfo?.name || `Quà #${d.giftId}`,
      image:
        d.giftDetails?.giftImage?.giftPictureUrl ||
        d.gift?.image?.urlList?.[0] ||
        d.gift?.icon?.urlList?.[0] ||
        d.extendedGiftInfo?.image?.url_list?.[0] ||
        '',
      count,
      diamonds: each * count,
    };
    state.diamonds += gift.diamonds;
    const g = (state.topGifters[user.id] ||= { ...user, diamonds: 0 });
    g.diamonds += gift.diamonds;
    emitEvent('gift', { user, gift });
    pushState();
  },
  like(d) {
    const count = num(d.likeCount, d.count);
    const total = num(d.totalLikeCount, d.total);
    state.totalLikes = total > state.totalLikes ? total : state.totalLikes + count;
    emitEvent('like', { user: normUser(d.user), count });
    pushState();
  },
  follow(d) {
    state.follows += 1;
    emitEvent('follow', { user: normUser(d.user) });
    pushState();
  },
  share(d) {
    emitEvent('share', { user: normUser(d.user) });
  },
  member(d) {
    emitEvent('member', { user: normUser(d.user) });
  },
  roomUser(d) {
    state.viewers = num(d.viewerCount, d.total, state.viewers);
    pushState();
  },
};

// ---- Kết nối / ngắt kết nối ----------------------------------------
async function connectTo(username) {
  await disconnect(false);
  manualStop = false;
  currentUser = username.replace(/^@/, '').trim();
  if (!currentUser) return setStatus('error', 'Bạn chưa nhập username TikTok');

  setStatus('connecting', `Đang kết nối tới @${currentUser}...`);
  const conn = new TikTokLiveConnection(currentUser, {
    enableExtendedGiftInfo: true,
    processInitialData: false,
    ...(SIGN_API_KEY ? { signApiKey: SIGN_API_KEY } : {}),
  });
  connection = conn;

  conn.on(WebcastEvent.CHAT, handlers.chat);
  conn.on(WebcastEvent.GIFT, handlers.gift);
  conn.on(WebcastEvent.LIKE, handlers.like);
  conn.on(WebcastEvent.FOLLOW, handlers.follow);
  conn.on(WebcastEvent.SHARE, handlers.share);
  conn.on(WebcastEvent.MEMBER, handlers.member);
  conn.on(WebcastEvent.ROOM_USER, handlers.roomUser);
  conn.on(WebcastEvent.STREAM_END, () => {
    setStatus('offline', 'Phiên live đã kết thúc');
    connection = null;
  });
  conn.on(ControlEvent.DISCONNECTED, () => {
    if (connection !== conn || manualStop) return;
    setStatus('connecting', 'Mất kết nối, thử lại sau 10 giây...');
    reconnectTimer = setTimeout(() => connectTo(currentUser), 10_000);
  });
  conn.on(ControlEvent.ERROR, (err) => console.error('Lỗi:', err?.info || err?.message || err));

  try {
    const s = await conn.connect();
    setStatus('connected', `Đã kết nối @${currentUser} (room ${s.roomId})`);
  } catch (err) {
    connection = null;
    const msg = String(err?.message || err);
    if (/offline|not.*live|UserOffline/i.test(msg) || err?.name === 'UserOfflineError') {
      setStatus('offline', `@${currentUser} chưa phát live. Hãy bật live trước rồi bấm Kết nối.`);
    } else if (/Room ID/i.test(msg)) {
      setStatus('error', `Không tìm thấy phiên live của @${currentUser}. Kiểm tra lại username, chắc chắn kênh đang live và máy có Internet.`);
    } else if (/rate|429|limit/i.test(msg)) {
      setStatus('error', 'Bị giới hạn số lần kết nối. Đợi vài phút hoặc thêm EULER_API_KEY vào file .env.');
    } else {
      setStatus('error', `Không kết nối được: ${msg}`);
    }
  }
}

async function disconnect(isManual = true) {
  clearTimeout(reconnectTimer);
  if (isManual) manualStop = true;
  const conn = connection;
  connection = null;
  if (conn) {
    try {
      await conn.disconnect();
    } catch {}
  }
  if (isManual) setStatus('idle', 'Đã ngắt kết nối');
}

// ---- API cho trang điều khiển --------------------------------------
app.post('/api/connect', (req, res) => {
  connectTo(String(req.body?.username || ''));
  res.json({ ok: true });
});
app.post('/api/disconnect', async (_req, res) => {
  await disconnect(true);
  res.json({ ok: true });
});
app.post('/api/reset', (_req, res) => {
  Object.assign(state, { totalLikes: 0, diamonds: 0, follows: 0, topGifters: {} });
  pushState();
  res.json({ ok: true });
});
app.post('/api/goal', (req, res) => {
  state.likeGoal = Math.max(1, Number(req.body?.likeGoal) || 1000);
  pushState();
  res.json({ ok: true });
});

// Chế độ thử: giả lập sự kiện để test overlay khi chưa live
const fakeNames = ['Lan Anh', 'Minh Tuấn', 'Hoàng Nam', 'Thu Trang', 'Quốc Bảo', 'Ngọc Hân'];
const fakeComments = ['Xin chào!', 'Live hay quá 😍', 'Cho xin link với', 'Hello từ Hà Nội', 'Thả tim nè ❤️'];
const fakeGifts = [
  { giftName: 'Rose', diamondCount: 1 },
  { giftName: 'TikTok', diamondCount: 1 },
  { giftName: 'Finger Heart', diamondCount: 5 },
  { giftName: 'Galaxy', diamondCount: 1000 },
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
app.post('/api/simulate', (req, res) => {
  const type = req.body?.type;
  const name = pick(fakeNames);
  const user = { uniqueId: name.toLowerCase().replace(/\s/g, '_'), nickname: name };
  if (type === 'chat') handlers.chat({ user, comment: pick(fakeComments) });
  else if (type === 'gift')
    handlers.gift({ user, repeatCount: 1 + Math.floor(Math.random() * 5), repeatEnd: true, giftDetails: { giftType: 1, ...pick(fakeGifts) } });
  else if (type === 'like') handlers.like({ user, likeCount: 15 + Math.floor(Math.random() * 50) });
  else if (type === 'follow') handlers.follow({ user });
  else if (type === 'share') handlers.share({ user });
  else return res.status(400).json({ ok: false });
  res.json({ ok: true });
});

io.on('connection', (socket) => socket.emit('state', publicState()));

server.listen(PORT, () => {
  console.log('==============================================');
  console.log(` Bảng điều khiển: http://localhost:${PORT}`);
  console.log(` Overlay (OBS / LIVE Studio): http://localhost:${PORT}/overlay.html`);
  console.log('==============================================');
  if (process.env.TIKTOK_USERNAME) connectTo(process.env.TIKTOK_USERNAME);
});
