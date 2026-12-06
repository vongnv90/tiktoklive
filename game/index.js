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

export function setupGame({ app, io, server }) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const assetsDir = path.join(dir, '..', 'public', 'game', 'assets');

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
  nsp.on('connection', (socket) => {
    socket.emit('config', config);
    socket.emit('state', engine.publicState());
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
