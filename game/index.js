// ===============================================================
//  Module game "Mèo Boss vs Chó Ngố" - điểm gắn vào server.js
//  - Socket.IO namespace '/game': phát 'state', 'config', 'fx', 'log'
//  - REST API /api/game/*: dashboard, simulator, cấu hình
//  - onLiveEvent(type, payload): nhận bình luận / quà từ live thật
// ===============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameEngine } from './engine.js';
import { createConfigStore, createSaveStore } from './storage.js';
import { simUser, simGift, runSpamTest } from './simulator.js';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i;
const AUDIO_EXT = /\.(mp3|ogg|wav|m4a|aac|webm)$/i;
// Lệnh âm thanh dashboard được phép gửi tới overlay
const AUDIO_COMMANDS = ['unlock', 'testVoice', 'reload'];

// Lọc trạng thái âm thanh overlay gửi lên (chỉ giữ trường đã biết, cắt chuỗi dài)
function cleanOverlayStatus(st) {
  if (!st || typeof st !== 'object') return null;
  const str = (v, n = 80) => (typeof v === 'string' ? v.slice(0, n) : null);
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 30).map((x) => x.slice(0, 80)) : []);
  return {
    kind: str(st.kind, 20),
    enabled: st.enabled === true,
    localMute: st.localMute === true,
    blocked: st.blocked === true,
    context: str(st.context, 20),
    bgm: str(st.bgm, 20),
    bgmFile: str(st.bgmFile),
    voiceState: str(st.voiceState, 20),
    voice: str(st.voice),
    voiceLang: str(st.voiceLang, 20),
    voicesCount: Number(st.voicesCount) || 0,
    sfxLoaded: list(st.sfxLoaded),
    sfxMissing: list(st.sfxMissing),
  };
}

export function setupGame({ app, io, server }) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const assetsDir = path.join(dir, '..', 'public', 'game', 'assets');
  // Thư mục chứa file âm thanh, theo thứ tự ưu tiên (spec: assets/audio; nhận thêm public/game/audio)
  const audioDirs = [
    { dir: path.join(assetsDir, 'audio'), url: '/game/assets/audio/', label: 'public/game/assets/audio' },
    { dir: path.join(dir, '..', 'public', 'game', 'audio'), url: '/game/audio/', label: 'public/game/audio' },
  ];

  const configStore = createConfigStore(dir);
  let config = configStore.load();
  const saveStore = createSaveStore(dir, config.saveDebounceMs);
  const engine = new GameEngine(config, saveStore.load());
  saveStore.bind(() => engine.getSaveData());
  engine.on('persist', () => saveStore.schedule());

  // ---- Realtime: phát full state, tối đa broadcastMaxPerSecond lần/giây ----
  const nsp = io.of('/game');
  let broadcasts = 0;
  let lastEmit = 0;
  let pending = null;
  function scheduleState() {
    if (pending) return;
    const gap = 1000 / Math.max(1, config.broadcastMaxPerSecond);
    const wait = Math.max(0, lastEmit + gap - Date.now());
    pending = setTimeout(() => {
      pending = null;
      lastEmit = Date.now();
      broadcasts += 1;
      nsp.emit('state', engine.publicState());
    }, wait);
  }
  engine.on('change', scheduleState);
  engine.on('fx', (e) => nsp.emit('fx', e));
  engine.on('log', (e) => nsp.emit('log', e));

  // Trạng thái âm thanh của từng overlay đang mở (OBS, trình duyệt, khung xem trước) -> dashboard
  const overlays = new Map();
  const pushOverlays = () => nsp.emit('overlays', [...overlays.values()]);
  nsp.on('connection', (socket) => {
    socket.emit('config', config);
    socket.emit('state', engine.publicState());
    socket.emit('overlays', [...overlays.values()]);
    socket.on('overlay:status', (st) => {
      const clean = cleanOverlayStatus(st);
      if (!clean) return;
      overlays.set(socket.id, { id: socket.id, ...clean, at: Date.now() });
      pushOverlays();
    });
    socket.on('disconnect', () => {
      if (overlays.delete(socket.id)) pushOverlays();
    });
  });

  // Áp dụng config mới cho toàn hệ thống
  function applyConfig(next) {
    config = next;
    engine.setConfig(next);
    saveStore.setDebounce(next.saveDebounceMs);
    nsp.emit('config', config);
  }

  // ---- REST API ---------------------------------------------------
  const body = (req) => req.body || {};

  app.get('/api/game/state', (_req, res) => res.json(engine.publicState()));
  app.get('/api/game/save', (_req, res) => res.json(engine.getSaveData()));
  app.get('/api/game/config', (_req, res) => res.json(config));

  // Lưu config: { config, mode: 'patch' | 'replace' }
  app.post('/api/game/config', (req, res) => {
    try {
      const next = configStore.save(config, body(req).config, body(req).mode);
      applyConfig(next);
      engine.log('Đã lưu cấu hình vào game/config.json');
      res.json({ ok: true, config });
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  // Danh sách ảnh đang có trong public/game/assets (overlay ưu tiên dùng ảnh thật)
  app.get('/api/game/assets', (_req, res) => {
    let files = [];
    try { files = fs.readdirSync(assetsDir).filter((f) => IMAGE_EXT.test(f)); } catch {}
    res.json({ files });
  });

  // File âm thanh đang có (cùng tên ở 2 thư mục thì lấy thư mục ưu tiên) + đối chiếu với tên file trong config
  app.get('/api/game/audio', (_req, res) => {
    const found = {}; // tên file -> { url, folder }
    for (const d of audioDirs) {
      let list = [];
      try { list = fs.readdirSync(d.dir).filter((f) => AUDIO_EXT.test(f)); } catch {}
      for (const f of list) if (!found[f]) found[f] = { url: d.url + encodeURIComponent(f), folder: d.label };
    }
    const a = config.audio;
    const expected = [{ key: 'bgm', file: a.bgm }, ...Object.entries(a.sfx || {}).map(([key, d]) => ({ key, file: d?.file }))]
      .filter((e) => e.file)
      .map((e) => ({ ...e, present: !!found[e.file], folder: found[e.file]?.folder || null }));
    const urls = Object.fromEntries(Object.entries(found).map(([f, v]) => [f, v.url]));
    res.json({ folder: audioDirs[0].label, folders: audioDirs.map((d) => d.label), files: Object.keys(found), urls, expected });
  });

  // Dashboard gửi lệnh âm thanh tới mọi overlay: mở khoá, thử giọng đọc, nạp lại file
  app.post('/api/game/audio/command', (req, res) => {
    const action = String(body(req).action || '');
    if (!AUDIO_COMMANDS.includes(action)) return res.status(400).json({ ok: false, error: 'Lệnh âm thanh không hợp lệ' });
    nsp.emit('audioCmd', { action });
    res.json({ ok: true, overlays: overlays.size });
  });

  // Điều khiển thủ công
  app.post('/api/game/admin', (req, res) => {
    const { action, enabled, value } = body(req);
    if (action === 'setGoal') {
      if (!engine.setGoal(value)) return res.status(400).json({ ok: false, error: 'Mục tiêu không hợp lệ' });
      engine.log(`[Thủ công] Đặt mục tiêu buổi live: ${engine.state.goalCoins} xu`);
      return res.json({ ok: true, message: `Mục tiêu buổi live: ${engine.state.goalCoins} xu` });
    }
    if (action === 'toggleAuto') {
      const on = typeof enabled === 'boolean' ? enabled : !config.randomEvents.enabled;
      applyConfig(configStore.save(config, { randomEvents: { enabled: on } }));
      engine.log(on ? 'Bật sự kiện tự động' : 'Tắt sự kiện tự động');
      return res.json({ ok: true, message: on ? 'Đã bật sự kiện tự động' : 'Đã tắt sự kiện tự động' });
    }
    const message = engine.adminAction(String(action || ''));
    if (message === null) return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ' });
    engine.log(`[Thủ công] ${message}`);
    res.json({ ok: true, message });
  });

  // Simulator: bình luận giả
  app.post('/api/game/sim/chat', (req, res) => {
    const user = simUser(body(req).username);
    const result = engine.handleChat(user, String(body(req).text || ''));
    res.json({ ok: true, user: user.id, result });
  });

  // Simulator: quà giả { username, tier: small|medium|large } hoặc { coins, count }
  app.post('/api/game/sim/gift', (req, res) => {
    const user = simUser(body(req).username);
    const gift = simGift(config, body(req));
    const result = engine.handleGift(user, gift);
    res.json({ ok: true, user: user.id, gift, result });
  });

  // Simulator: spam test 50 lệnh / 10 user / 5 giây
  let spamRunning = false;
  app.post('/api/game/sim/spam', async (_req, res) => {
    if (spamRunning) return res.status(409).json({ ok: false, error: 'Spam test đang chạy' });
    spamRunning = true;
    engine.log('Bắt đầu spam test: 50 lệnh từ 10 user trong 5 giây');
    try {
      const summary = await runSpamTest(engine, { broadcastCount: () => broadcasts });
      engine.log(`Spam test xong: ${summary.accepted}/${summary.sent} lệnh được nhận`);
      res.json({ ok: true, summary });
    } finally {
      spamRunning = false;
    }
  });

  // ---- Khởi động & tắt -------------------------------------------
  engine.start();

  // Ghi save.json ngay khi tắt server (Ctrl+C / đóng cửa sổ), không chờ debounce
  let closing = false;
  const onSignal = () => {
    if (closing) return;
    closing = true;
    saveStore.flush();
    process.exit(0);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, onSignal);
  process.on('exit', () => saveStore.pending && saveStore.flush());

  server?.once('listening', () =>
    setImmediate(() => {
      const port = server.address()?.port;
      console.log(` Game overlay:   http://localhost:${port}/game/overlay.html`);
      console.log(` Game dashboard: http://localhost:${port}/game/dashboard.html`);
      console.log('==============================================');
    }),
  );

  // Nhận sự kiện từ live thật (server.js gọi trong emitEvent)
  return {
    engine,
    onLiveEvent(type, payload) {
      try {
        if (type === 'chat') engine.handleChat(payload.user, payload.comment);
        else if (type === 'gift') {
          engine.handleGift(payload.user, { name: payload.gift?.name, count: payload.gift?.count, coins: payload.gift?.diamonds });
        }
      } catch (e) {
        console.error('[game] Lỗi xử lý sự kiện live:', e);
      }
    },
  };
}
