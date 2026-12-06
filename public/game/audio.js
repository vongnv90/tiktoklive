// ===============================================================
//  Âm thanh overlay "Mèo Boss vs Chó Ngố"
//  3 lớp: nhạc nền (lặp, tự nhỏ lại khi có giọng đọc / hiệu ứng lớn),
//         hiệu ứng theo file (chống chồng tiếng, ưu tiên), giọng đọc TTS.
//  Thiếu file, thiếu giọng tiếng Việt hay trình duyệt chặn tiếng
//  -> game vẫn chạy bình thường, chỉ thiếu tiếng.
// ===============================================================
window.createGameAudio = function createGameAudio(opts = {}) {
  const BASE = '/game/assets/audio/';
  const kind = opts.kind || 'browser';
  const hardMute = !!opts.hardMute; // ?sound=0: tắt hẳn
  let localMute = !!opts.localMute; // khung xem trước trên dashboard: im lặng cho tới khi bấm "Bật âm thanh"
  const onStatus = opts.onStatus || (() => {});
  const onCaption = opts.onCaption || (() => {});
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
  const now = () => performance.now();

  let cfg = null;
  let available = new Set(); // file âm thanh đang có trên server
  let urls = {}; // tên file -> đường dẫn (server cho biết file nằm ở thư mục nào)
  let version = Date.now(); // chống cache khi nạp lại file
  const urlOf = (file) => (urls[file] || BASE + encodeURIComponent(file)) + '?v=' + version;
  let started = false; // đã thử mở tiếng lần đầu (tránh báo "bị chặn" sai lúc mới tải)
  const log = []; // nhật ký kiểm thử: window.__game.audio.log
  function note(type, key, extra) {
    log.push({ t: Math.round(now()), type, key, extra });
    if (log.length > 200) log.shift();
  }

  const canPlay = () => !!cfg && cfg.enabled && !hardMute && !localMute;

  // ---- AudioContext cho hiệu ứng ----
  let ctx = null;
  let sfxBus = null;
  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      sfxBus = ctx.createGain();
      sfxBus.gain.value = clamp(cfg?.sfxVolume ?? 0.8, 0, 1);
      sfxBus.connect(ctx.destination);
      ctx.onstatechange = () => { checkBlocked(); report(); };
    } catch {
      ctx = null;
    }
    return ctx;
  }

  // ---- Nhạc nền: thẻ <audio> lặp vòng (không giải mã cả bài vào RAM) ----
  const bgm = new Audio();
  bgm.loop = true;
  bgm.preload = 'auto';
  bgm.volume = 0;
  let bgmState = 'off'; // off | missing | loading | ready | playing | error
  let bgmBlocked = false;
  let bgmLevel = 0;
  bgm.addEventListener('error', () => {
    if (!bgm.getAttribute('src')) return;
    bgmState = 'error';
    note('bgm', 'error');
    report();
  });
  bgm.addEventListener('canplay', () => { if (bgmState === 'loading') { bgmState = 'ready'; report(); } });
  bgm.addEventListener('playing', () => { bgmState = 'playing'; bgmBlocked = false; note('bgm', 'playing'); checkBlocked(); report(); });
  bgm.addEventListener('pause', () => { if (bgmState === 'playing') { bgmState = 'ready'; report(); } });

  // Đặt nguồn nhạc nền theo config; file không có trên server thì chạy không nhạc
  function setBgmSource() {
    const file = cfg?.bgm;
    if (!file || !available.has(file)) {
      if (bgm.getAttribute('src')) {
        bgm.pause();
        bgm.removeAttribute('src');
        bgm.load();
      }
      bgm.dataset.file = '';
      bgmState = file ? 'missing' : 'off';
      return;
    }
    const url = urlOf(file);
    if (bgm.dataset.file === url) return;
    bgm.dataset.file = url;
    bgm.src = url;
    bgmState = 'loading';
  }

  function playBgmIfNeeded() {
    if (!canPlay() || !bgm.getAttribute('src') || bgmState === 'error' || !bgm.paused) return;
    const p = bgm.play();
    if (p && p.catch) {
      p.catch((e) => {
        if (e && e.name === 'NotAllowedError') bgmBlocked = true;
        checkBlocked();
        report();
      });
    }
  }

  // Âm lượng nhạc nền chuyển mượt về mức đích mỗi 50ms (ducking / tắt tiếng)
  let duckUntil = 0;
  let speaking = false;
  setInterval(() => {
    if (!cfg) return;
    const ducked = speaking || now() < duckUntil || active.some((a) => a.duck && !a.done);
    const full = clamp(cfg.bgmVolume, 0, 1);
    const target = canPlay() ? full * (ducked ? clamp(cfg.duckRatio, 0, 1) : 1) : 0;
    const step = Math.max(0.003, Math.max(full, 0.05) * (50 / Math.max(50, cfg.duckFadeMs || 400)));
    bgmLevel = target > bgmLevel ? Math.min(target, bgmLevel + step) : Math.max(target, bgmLevel - step);
    if (Math.abs(bgm.volume - bgmLevel) > 0.0005) bgm.volume = bgmLevel;
    if (!canPlay() && bgmLevel === 0 && !bgm.paused) bgm.pause();
  }, 50);

  // ---- Hiệu ứng âm thanh ----
  const buffers = new Map(); // file -> AudioBuffer | 'loading' | 'error'
  const lastPlayed = {}; // key -> thời điểm phát gần nhất
  let active = []; // hiệu ứng đang phát { key, priority, src, duck, done }

  // Giải mã các file hiệu ứng có trên server (file ngắn nên giữ trong RAM)
  async function loadSfx() {
    if (!cfg) return;
    for (const d of Object.values(cfg.sfx || {})) {
      const f = d && d.file;
      if (!f || !available.has(f) || buffers.has(f)) continue;
      buffers.set(f, 'loading');
      try {
        const r = await fetch(urlOf(f));
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.arrayBuffer();
        if (!ensureCtx()) throw new Error('Trình duyệt không hỗ trợ WebAudio');
        buffers.set(f, await ctx.decodeAudioData(data));
      } catch (e) {
        buffers.set(f, 'error');
        console.warn('[audio] Không đọc được', f, e);
      }
    }
    report();
  }

  function stopItem(a) {
    a.done = true;
    try { a.src.stop(); } catch {}
  }

  // Phát hiệu ứng theo khoá trong config.audio.sfx. Trả về true nếu có phát
  function play(key) {
    if (!canPlay()) return false;
    const d = cfg.sfx && cfg.sfx[key];
    if (!d) return false;
    const t = now();
    // Cùng một hiệu ứng không phát quá 1 lần / sfxMinGapMs
    if (t - (lastPlayed[key] ?? -1e9) < (cfg.sfxMinGapMs || 0)) { note('sfx-skip', key, 'gap'); return false; }
    const buf = buffers.get(d.file);
    if (!(buf instanceof AudioBuffer)) {
      if (cfg.synthFallback && ctx && ctx.state === 'running') {
        lastPlayed[key] = t;
        synth(key);
        note('sfx-synth', key);
        return true;
      }
      note('sfx-skip', key, 'missing'); // thiếu file -> bỏ qua lặng lẽ
      return false;
    }
    if (!ctx || ctx.state !== 'running') { note('sfx-skip', key, 'blocked'); return false; }
    const priority = Number(d.priority) || 0;
    active = active.filter((a) => !a.done);
    const max = Math.max(1, Math.floor(cfg.maxConcurrentSfx) || 1);
    while (active.length >= max) {
      // Đủ số tiếng: chỉ nhường chỗ nếu tiếng mới quan trọng hơn tiếng thấp nhất (cùng mức: tiếng cũ nhất)
      const low = active.reduce((m, a) => (a.priority < m.priority ? a : m));
      if (low.priority >= priority) { note('sfx-skip', key, 'busy'); return false; }
      stopItem(low);
      active = active.filter((a) => !a.done);
      note('sfx-stop', low.key, 'replaced by ' + key);
    }
    lastPlayed[key] = t;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(sfxBus);
    const item = { key, priority, src, duck: !!d.duck, done: false };
    src.onended = () => { item.done = true; active = active.filter((a) => a !== item); };
    active.push(item);
    src.start();
    note('sfx', key);
    return true;
  }

  // Tiếng bíp tổng hợp (chỉ dùng khi synthFallback = true và thiếu file)
  const SYNTH = {
    dogStep: [[220, 0, 0.12]],
    catMeow: [[880, 0, 0.15], [660, 0.12, 0.25]],
    dogWhimper: [[500, 0, 0.2], [380, 0.18, 0.35]],
    eat: [[300, 0, 0.08], [300, 0.15, 0.08], [300, 0.3, 0.08]],
    coinSmall: [[990, 0, 0.3]],
    event: [[660, 0, 0.5], [523, 0.45, 0.7]],
    chase: [[392, 0, 0.12], [440, 0.12, 0.12], [494, 0.24, 0.12], [523, 0.36, 0.3]],
    fanfare: [[523, 0, 0.4], [659, 0.12, 0.4], [784, 0.24, 0.4], [1046, 0.36, 0.6]],
    levelup: [[523, 0, 0.25], [784, 0.15, 0.25], [1046, 0.3, 0.5]],
  };
  function synth(key) {
    for (const [freq, at, dur] of SYNTH[key] || [[600, 0, 0.2]]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.25, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + dur);
      o.connect(g).connect(sfxBus);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + dur);
    }
  }

  // ---- Giọng đọc (Web Speech API) ----
  const synthOK = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  let voice = null;
  let voiceState = synthOK ? 'loading' : 'unsupported'; // loading | ok | none | unsupported
  let voicesCount = 0;
  let voicesWaited = false;
  let ttsBlocked = false;

  // Chọn giọng: đúng tên trong config -> đúng lang (vi-VN) -> cùng ngôn ngữ (vi)
  function pickVoice() {
    if (!synthOK) return;
    const list = speechSynthesis.getVoices() || [];
    voicesCount = list.length;
    if (!list.length && !voicesWaited) { voiceState = 'loading'; return; }
    const t = (cfg && cfg.tts) || {};
    const norm = (s) => String(s || '').toLowerCase().replace('_', '-');
    const want = norm(t.lang || 'vi-VN');
    const base = want.split('-')[0];
    voice =
      (t.voiceName && list.find((v) => v.name === t.voiceName)) ||
      list.find((v) => norm(v.lang) === want) ||
      list.find((v) => norm(v.lang).split('-')[0] === base) ||
      null;
    voiceState = voice ? 'ok' : 'none';
  }
  if (synthOK) {
    speechSynthesis.onvoiceschanged = () => { pickVoice(); report(); pump(); };
    // Một số trình duyệt không bao giờ báo voiceschanged -> sau 2.5 giây coi như đã có đủ danh sách
    setTimeout(() => { voicesWaited = true; pickVoice(); report(); pump(); }, 2500);
  }

  // Lọc tên người dùng trước khi đọc: bỏ emoji, ký tự đặc biệt; chữ kiểu "𝓛𝓪𝓷" về chữ thường
  function cleanName(name) {
    const max = Math.max(1, Math.floor(cfg?.tts?.maxNameLength) || 30);
    const s = String(name ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return s.slice(0, max).trim() || 'bạn';
  }

  let queue = []; // câu chờ đọc { key, text, priority, at }
  let current = null;
  let speakTimer = null;

  // Thêm câu vào hàng đợi. Đầy hàng đợi: câu mới quan trọng hơn thay câu kém nhất chưa đọc
  function say(key, vars = {}) {
    const t = cfg && cfg.tts;
    if (!t || !t.enabled || !canPlay()) return false;
    const m = t.messages && t.messages[key];
    if (!m || !m.text) return false;
    const text = String(m.text).replace(/\{(\w+)\}/g, (_, k) => (k === 'username' ? cleanName(vars.username) : String(vars[k] ?? '')));
    const item = { key, text, priority: Number(m.priority) || 0, at: now() };
    const max = Math.max(1, Math.floor(t.queueMax) || 1);
    if (queue.length >= max) {
      const low = queue.reduce((a, q) => (q.priority < a.priority ? q : a));
      if (low.priority >= item.priority) { note('tts-skip', key, 'queue full'); return false; }
      queue.splice(queue.indexOf(low), 1);
      note('tts-drop', low.key, 'replaced by ' + key);
    }
    queue.push(item);
    queue.sort((a, b) => b.priority - a.priority || a.at - b.at);
    pump();
    return true;
  }

  // Đọc câu kế tiếp. Không có giọng hợp lệ -> hiện chữ trên overlay thay cho giọng đọc
  function pump() {
    if (current || !queue.length) return;
    if (!canPlay()) { queue = []; return; }
    if (voiceState === 'loading') return; // chờ danh sách giọng
    const item = queue.shift();
    const t = cfg.tts;
    const rate = clamp(t.rate || 1, 0.1, 10);
    const est = 1500 + (item.text.length * 75) / rate;
    current = item;
    const done = () => {
      if (current !== item) return;
      clearTimeout(speakTimer);
      current = null;
      speaking = false;
      onCaption(null);
      setTimeout(pump, 250);
    };
    if (!voice) {
      onCaption(item.text);
      note('caption', item.key, item.text);
      speakTimer = setTimeout(done, est);
      return;
    }
    const u = new SpeechSynthesisUtterance(item.text);
    u.voice = voice;
    u.lang = voice.lang || t.lang;
    u.rate = rate;
    u.pitch = clamp(t.pitch ?? 1, 0, 2);
    u.volume = clamp(cfg.ttsVolume ?? 1, 0, 1);
    u.onend = done;
    u.onerror = (e) => {
      if (e.error === 'not-allowed') { ttsBlocked = true; checkBlocked(); report(); }
      note('tts-error', item.key, e.error);
      done();
    };
    item.u = u; // giữ tham chiếu để Chrome không thu gom mất sự kiện onend
    speaking = true; // nhạc nền nhỏ lại trong lúc đọc
    speakTimer = setTimeout(() => { speechSynthesis.cancel(); done(); }, est * 2 + 4000);
    speechSynthesis.speak(u);
    note('tts', item.key, item.text);
  }

  // Dừng ngay mọi tiếng (tắt âm thanh)
  function silenceNow() {
    active.forEach(stopItem);
    active = [];
    queue = [];
    if (current) {
      current = null;
      speaking = false;
      clearTimeout(speakTimer);
      onCaption(null);
    }
    if (synthOK) speechSynthesis.cancel();
  }

  // ---- Bị trình duyệt chặn tự phát tiếng? ----
  let blocked = false;
  function checkBlocked() {
    const ctxBlocked = !!ctx && ctx.state === 'suspended';
    blocked = started && canPlay() && (ctxBlocked || bgmBlocked || ttsBlocked);
  }

  // Thử mở tiếng (không cần thao tác người dùng nếu trình duyệt cho phép, ví dụ OBS)
  function tryStart() {
    if (!canPlay()) { checkBlocked(); report(); return; }
    ensureCtx();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    playBgmIfNeeded();
    // resume() bị chặn thì treo, không báo lỗi -> kiểm tra lại sau một nhịp
    setTimeout(() => { started = true; checkBlocked(); report(); pump(); }, 500);
  }

  // Mở khoá tiếng: gọi trong thao tác người dùng (bấm nút / bấm vào trang) hoặc lệnh từ dashboard
  function unlock() {
    bgmBlocked = false;
    ttsBlocked = false;
    tryStart();
  }

  // Hỏi server danh sách file âm thanh đang có; force = nạp lại cả file đã đọc
  async function refreshFiles(force = false) {
    try {
      const j = await (await fetch('/api/game/audio', { cache: 'no-store' })).json();
      available = new Set(j.files || []);
      urls = j.urls || {};
    } catch {}
    if (force) {
      version = Date.now();
      buffers.clear();
    }
    setBgmSource();
    await loadSfx();
    tryStart();
  }

  // Áp dụng config.audio mới (âm lượng, bật/tắt, tên file...)
  function setConfig(next) {
    cfg = next || null;
    if (!cfg) return;
    if (sfxBus) sfxBus.gain.value = clamp(cfg.sfxVolume, 0, 1);
    pickVoice();
    if (!canPlay()) silenceNow();
    setBgmSource();
    loadSfx();
    tryStart();
  }

  function setLocalMute(on) {
    localMute = !!on;
    if (localMute) silenceNow();
    else tryStart();
  }

  // ---- Báo trạng thái (overlay gửi lên dashboard) ----
  function status() {
    const sfxLoaded = [];
    const sfxMissing = [];
    for (const [key, d] of Object.entries((cfg && cfg.sfx) || {})) {
      const b = d && buffers.get(d.file);
      if (b instanceof AudioBuffer) sfxLoaded.push(key);
      else if (!d || !available.has(d.file) || b === 'error') sfxMissing.push(d?.file || key);
    }
    return {
      kind,
      enabled: !!(cfg && cfg.enabled),
      localMute: localMute || hardMute,
      blocked,
      context: ctx ? ctx.state : 'none',
      bgm: !cfg?.bgm ? 'off' : bgmBlocked ? 'blocked' : bgmState,
      bgmFile: cfg?.bgm || '',
      voiceState,
      voice: voice ? voice.name : null,
      voiceLang: voice ? voice.lang : null,
      voicesCount,
      sfxLoaded,
      sfxMissing,
    };
  }
  let reportTimer = null;
  function report() {
    if (reportTimer) return;
    reportTimer = setTimeout(() => { reportTimer = null; onStatus(status()); }, 200);
  }

  return {
    setConfig,
    setLocalMute,
    unlock,
    refreshFiles,
    play,
    say,
    status,
    cleanName,
    log,
    get blocked() { return blocked; },
    get bgmVolume() { return bgm.volume; },
    get queue() { return queue.map((q) => q.text); },
  };
};
