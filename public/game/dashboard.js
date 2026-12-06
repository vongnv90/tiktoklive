// ===============================================================
//  Dashboard game: trạng thái, điều khiển thủ công, simulator, cấu hình
// ===============================================================
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
  const post = async (url, body = {}) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  };

  const CAT_LABEL = { sleeping: '😴 ngủ', oneEye: '👁️ hé một mắt', awake: '❗ thức', angry: '💢 nổi giận', chasing: '💨 đuổi theo', eating: '🐟 đang ăn' };
  const DOG_LABEL = { sitting: '🐶 ngồi', sneaking: '🤫 rón rén', frozen: '😱 đơ người', eating: '😋 đang ăn', running: '💨 chạy vòng', begging: '🥺 xin lỗi' };
  const EVENT_LABEL = { mouse: '🐭 Chuột chạy qua', doorbell: '🔔 Chuông cửa', spill: '🍽️ Đĩa cá bị đổ' };
  const REASON = {
    notCommand: 'không phải lệnh', userCooldown: 'chống spam cá nhân', globalCooldown: 'đang hồi chiêu',
    busy: 'nhân vật đang bận', noEvent: 'không có sự kiện chuột', duplicate: 'đã bắt chuột rồi', unknownCommand: 'lệnh không hỗ trợ',
  };
  const CMD_LABEL = { feedDog: 'cho chó ăn', catSleep: 'mèo ngủ', catWake: 'mèo dậy', catEat: 'mèo ăn', catchMouse: 'bắt chuột' };
  const FAKE = ['Lan Anh', 'Minh Tuấn', 'Hoàng Nam', 'Thu Trang', 'Quốc Bảo', 'Ngọc Hân', 'Đức Huy', 'Mai Phương', 'Gia Bảo', 'Khánh Linh', 'Bảo Ngọc', 'Tiến Dũng'];

  let state = null;
  let config = null;
  let clockOffset = 0;

  // ---- Link overlay ----
  const overlayUrl = location.origin + '/game/overlay.html';
  $('overlayUrl').textContent = overlayUrl;
  $('preview').src = '/game/overlay.html?preview=1&listen=0'; // im lặng cho tới khi bấm "Bật âm thanh"
  $('btnCopy').onclick = () => { navigator.clipboard?.writeText(overlayUrl); toast('Đã copy link overlay'); };

  let toastTimer;
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---- Nhật ký ----
  function log(text, cls = '', time = Date.now()) {
    const div = document.createElement('div');
    div.className = cls;
    div.innerHTML = `<time>${new Date(time).toLocaleTimeString('vi-VN')}</time>${text}`;
    const box = $('log');
    box.prepend(div);
    while (box.children.length > 200) box.lastChild.remove();
  }

  // ---- Trạng thái ----
  function render(s) {
    $('vCat').textContent = s.catFullness;
    $('fCat').style.width = s.catFullness + '%';
    $('vDog').textContent = s.dogHunger;
    $('fDog').style.width = s.dogHunger + '%';
    $('vGoal').textContent = `${fmt(s.sessionCoins)} / ${fmt(s.goalCoins)} xu`;
    $('fGoal').style.width = Math.min(100, (s.sessionCoins / Math.max(1, s.goalCoins)) * 100) + '%';
    let steps = '';
    for (let i = 0; i <= s.maxStep; i++) steps += `<span class="${i <= s.dogStep ? 'on' : ''} ${i === s.maxStep ? 'plate' : ''}">${i === s.maxStep ? '🐟' : i}</span>`;
    $('steps').innerHTML = steps;
    $('sCat').textContent = CAT_LABEL[s.catState] || s.catState;
    $('sHungry').classList.toggle('hidden', !s.catHungry);
    $('sDog').textContent = DOG_LABEL[s.dogState] || s.dogState;
    $('sFish').textContent = `${s.fishStolenCount} / ${s.totalFishStolen}`;
    $('sLevel').textContent = `${s.dogLevel} ${(s.accessories || []).map((a) => a.emoji).join(' ')}`;
    $('btnAuto').textContent = `Sự kiện tự động: ${s.randomEventsEnabled ? 'BẬT' : 'TẮT'}`;
    $('btnAuto').classList.toggle('on', s.randomEventsEnabled);
    const { topGifters, topCommanders, accessories, cooldownUntil, serverNow, ...rest } = s;
    $('json').textContent = JSON.stringify({ ...rest, topGifters, topCommanders }, null, 1);
    tick();
  }

  // Cập nhật các đồng hồ đếm ngược mỗi 250ms
  function tick() {
    if (!state) return;
    const now = Date.now() + clockOffset;
    const ev = state.currentEvent;
    $('sEvent').innerHTML = ev
      ? `<span class="badge hot">${EVENT_LABEL[ev.type]} · còn ${Math.max(0, Math.ceil((ev.endsAt - now) / 1000))}s${ev.progress ? ` · ${ev.progress.count}/${ev.progress.required} người` : ''}</span>`
      : 'không có';
    if (state.randomEventsEnabled) {
      const left = Math.max(0, Math.round((state.nextRandomAt - now) / 1000));
      $('sNext').textContent = `bật · lần tới sau ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    } else $('sNext').textContent = 'tắt';
    const cds = Object.entries(state.cooldownUntil || {})
      .map(([k, t]) => [k, Math.max(0, (t - now) / 1000)])
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${CMD_LABEL[k] || k} ${v.toFixed(1)}s`);
    $('sCd').textContent = cds.length ? cds.join(' · ') : 'sẵn sàng';
  }
  setInterval(tick, 250);

  // ---- Dữ liệu bền ----
  async function loadSave() {
    const d = await (await fetch('/api/game/save')).json();
    $('pLevel').textContent = d.dogLevel;
    $('pFish').textContent = d.totalFishStolen;
    $('pTop').innerHTML = d.allTimeTopGifters.slice(0, 10).map((g) => `<li>${esc(g.user)} — <b>${fmt(g.coins)}</b> xu</li>`).join('') || '<li class="muted">Chưa có</li>';
  }
  $('btnSave').onclick = loadSave;

  // ---- Điều khiển thủ công ----
  document.querySelectorAll('[data-admin]').forEach((b) => {
    b.onclick = async () => {
      const action = b.dataset.admin;
      if (action === 'resetSession' && !confirm('Reset buổi live? (Giữ lại cấp chó, tổng cá trộm và vinh danh mọi thời đại)')) return;
      const r = await post('/api/game/admin', { action });
      toast(r.message || r.error || 'Lỗi');
    };
  });
  $('btnAuto').onclick = async () => {
    const r = await post('/api/game/admin', { action: 'toggleAuto' });
    toast(r.message || r.error);
  };

  // ---- Simulator ----
  const simUser = () => ($('simRandom').checked ? FAKE[Math.floor(Math.random() * FAKE.length)] : $('simUser').value.trim() || 'tester');
  async function sendChat(text) {
    const r = await post('/api/game/sim/chat', { username: simUser(), text });
    const res = r.result || {};
    const label = res.command ? CMD_LABEL[res.command] : 'không khớp lệnh';
    const msg = res.accepted ? `✅ ${esc(res.detail)}` : `⛔ ${REASON[res.reason] || res.reason}`;
    log(`<b>@${esc(r.user)}</b>: "${esc(text)}" → <i>${esc(res.normalized)}</i> (${label}) ${msg}`, res.accepted ? 'res-ok' : 'res-no');
  }
  document.querySelectorAll('[data-chat]').forEach((b) => (b.onclick = () => sendChat(b.dataset.chat)));
  $('btnText').onclick = () => $('simText').value.trim() && sendChat($('simText').value);
  $('simText').addEventListener('keydown', (e) => e.key === 'Enter' && $('btnText').click());

  async function sendGift(body) {
    const r = await post('/api/game/sim/gift', { username: simUser(), ...body });
    if (!r.ok) return toast(r.error || 'Lỗi');
    const tier = { small: 'quà nhỏ', medium: 'quà vừa', large: 'quà lớn' }[r.result.tier] || 'chỉ cộng xu';
    log(`🎁 <b>@${esc(r.user)}</b> tặng ${esc(r.gift.name)} x${r.gift.count} = ${fmt(r.gift.coins)} xu → ${tier}`, 'res-ok');
  }
  document.querySelectorAll('[data-gift]').forEach((b) => (b.onclick = () => sendGift({ tier: b.dataset.gift })));
  $('btnGift').onclick = () => {
    const coins = Number($('giftCoins').value) || 0;
    const count = Number($('giftCount').value) || 1;
    if (coins <= 0) return toast('Nhập số xu mỗi món');
    sendGift({ coins: coins * count, count, giftName: 'Quà tuỳ chỉnh' });
  };

  $('btnSpam').onclick = async () => {
    const btn = $('btnSpam');
    btn.disabled = true;
    btn.textContent = '⏳ Đang spam (5 giây)...';
    $('spamResult').innerHTML = '';
    const r = await post('/api/game/sim/spam');
    btn.disabled = false;
    btn.textContent = '⚡ Spam test: 50 lệnh / 10 user / 5 giây';
    if (!r.ok) return toast(r.error || 'Lỗi');
    const s = r.summary;
    const rows = [
      ['Lệnh đã gửi', s.sent],
      ['Được nhận', s.accepted],
      ...Object.entries(s.acceptedByCommand).map(([k, v]) => [`&nbsp;&nbsp;↳ ${CMD_LABEL[k] || k}`, v]),
      ...Object.entries(s.rejected).map(([k, v]) => [`Bị bỏ qua: ${REASON[k] || k}`, v]),
      ['Thời gian xử lý TB / tối đa (ms)', `${s.avgHandleMs} / ${s.maxHandleMs}`],
      ['Độ trễ event loop tối đa (ms)', s.maxEventLoopLagMs],
      ['Số lần phát state (lần/giây)', `${s.broadcasts} (${s.broadcastsPerSecond}/s)`],
    ];
    $('spamResult').innerHTML = `<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
  };

  // ---- Cấu hình ----
  const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
  function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    keys.slice(0, -1).forEach((k) => (o = o[k] ||= {}));
    o[keys.at(-1)] = value;
  }
  function fillQuick() {
    document.querySelectorAll('#quick [data-path]').forEach((inp) => {
      if (document.activeElement === inp) return;
      const v = getPath(config, inp.dataset.path);
      const scale = Number(inp.dataset.scale) || 1;
      inp.value = typeof v === 'number' ? +(v / scale).toFixed(2) : v ?? '';
    });
  }
  $('btnQuick').onclick = async () => {
    const patch = {};
    document.querySelectorAll('#quick [data-path]').forEach((inp) => {
      const scale = Number(inp.dataset.scale) || 1;
      const value = inp.tagName === 'SELECT' ? inp.value : Math.round(Number(inp.value) * scale);
      setPath(patch, inp.dataset.path, value);
    });
    const r = await post('/api/game/config', { config: patch, mode: 'patch' });
    if (!r.ok) return toast('Lỗi: ' + r.error);
    if ($('applyGoal').checked) await post('/api/game/admin', { action: 'setGoal', value: patch.goal.initialCoins });
    toast('Đã lưu cấu hình');
  };
  $('btnLoadJson').onclick = () => ($('cfgJson').value = JSON.stringify(config, null, 2));
  $('btnSaveJson').onclick = async () => {
    let parsed;
    try { parsed = JSON.parse($('cfgJson').value); } catch (e) { return toast('JSON lỗi: ' + e.message); }
    const r = await post('/api/game/config', { config: parsed, mode: 'replace' });
    toast(r.ok ? 'Đã lưu toàn bộ cấu hình' : 'Lỗi: ' + r.error);
  };

  // ---- Âm thanh ----
  const KIND_LABEL = { obs: 'Overlay OBS', browser: 'Overlay trình duyệt', preview: 'Khung xem trước' };
  const BGM_LABEL = { playing: 'đang phát', ready: 'sẵn sàng', loading: 'đang tải', missing: 'thiếu file', error: 'lỗi file', off: 'không dùng', blocked: 'bị chặn' };
  let audioFiles = null; // kết quả /api/game/audio
  let overlays = []; // trạng thái âm thanh do từng overlay báo về
  let listening = false; // khung xem trước đang phát tiếng?

  function showAudioVal(inp) {
    const v = Number(inp.value);
    document.querySelector(`[data-out="${inp.dataset.apath}"]`).textContent = inp.dataset.unit === '%' ? `${v}%` : `${(v / 100).toFixed(2)}x`;
  }
  function fillAudio() {
    if (!config?.audio) return;
    document.querySelectorAll('#audioCfg [data-apath]').forEach((inp) => {
      if (document.activeElement !== inp) inp.value = Math.round(Number(getPath(config, inp.dataset.apath)) / Number(inp.dataset.scale));
      showAudioVal(inp);
    });
    const on = config.audio.enabled;
    $('btnAudioMaster').textContent = on ? '🔊 Âm thanh: BẬT' : '🔇 Âm thanh: TẮT';
    $('btnAudioMaster').classList.toggle('on', on);
    $('btnAudioMaster').classList.toggle('danger', !on);
  }
  // Kéo thanh trượt: hiện số ngay, thả tay mới lưu vào config.json (overlay áp dụng tức thì)
  document.querySelectorAll('#audioCfg [data-apath]').forEach((inp) => {
    inp.addEventListener('input', () => showAudioVal(inp));
    inp.addEventListener('change', async () => {
      const patch = {};
      setPath(patch, inp.dataset.apath, +(Number(inp.value) * Number(inp.dataset.scale)).toFixed(3));
      const r = await post('/api/game/config', { config: patch, mode: 'patch' });
      if (!r.ok) toast('Lỗi: ' + r.error);
    });
  });

  $('btnAudioMaster').onclick = async () => {
    const on = !config.audio.enabled;
    const r = await post('/api/game/config', { config: { audio: { enabled: on } }, mode: 'patch' });
    toast(r.ok ? (on ? 'Đã bật âm thanh overlay' : 'Đã tắt toàn bộ âm thanh overlay') : 'Lỗi: ' + r.error);
  };

  // "Bật âm thanh": thao tác bấm này cho phép khung xem trước phát tiếng (kích hoạt AudioContext),
  // đồng thời nhắc mọi overlay đang mở thử mở tiếng lại
  $('btnListen').onclick = () => {
    listening = !listening;
    $('preview').contentWindow?.postMessage({ type: 'game-audio', listen: listening }, location.origin);
    if (listening) post('/api/game/audio/command', { action: 'unlock' });
    $('btnListen').textContent = listening ? '🔇 Tắt nghe thử' : '🔊 Bật âm thanh';
    $('btnListen').classList.toggle('primary', !listening);
    $('btnListen').classList.toggle('on', listening);
    toast(listening ? 'Khung xem trước đang phát tiếng' : 'Khung xem trước im lặng');
  };
  // Khung xem trước tải lại thì giữ đúng trạng thái nghe thử
  $('preview').addEventListener('load', () => {
    if (listening) setTimeout(() => $('preview').contentWindow?.postMessage({ type: 'game-audio', listen: true }, location.origin), 500);
  });

  async function audioCmd(action, okText) {
    const r = await post('/api/game/audio/command', { action });
    toast(r.ok ? `${okText} (${r.overlays} overlay đang mở)` : r.error || 'Lỗi');
  }
  $('btnTestVoice').onclick = () => audioCmd('testVoice', 'Đã gửi câu đọc thử');
  $('btnAudioReload').onclick = () => { audioCmd('reload', 'Đã yêu cầu overlay nạp lại file'); loadAudioFiles(); };

  async function loadAudioFiles() {
    try { audioFiles = await (await fetch('/api/game/audio', { cache: 'no-store' })).json(); } catch { audioFiles = null; }
    renderAudio();
  }
  setInterval(loadAudioFiles, 15000);

  // Cảnh báo: thiếu file (server kiểm tra) + tình trạng từng overlay (overlay tự báo)
  function renderAudio() {
    const warn = [];
    if (config?.audio && !config.audio.enabled) warn.push(['bad', '🔇 Âm thanh đang TẮT: mọi overlay im lặng, game vẫn chạy bình thường.']);
    if (audioFiles) {
      const exp = audioFiles.expected || [];
      const bgm = exp.find((e) => e.key === 'bgm');
      const miss = exp.filter((e) => e.key !== 'bgm' && !e.present).map((e) => e.file);
      if (bgm && !bgm.present) warn.push(['bad', `⚠️ Thiếu file nhạc nền <code>${esc(audioFiles.folder)}/${esc(bgm.file)}</code>. Overlay đang chạy không nhạc.`]);
      if (miss.length) warn.push(['', `Thiếu ${miss.length}/${exp.length - 1} file hiệu ứng (game bỏ qua lặng lẽ): ${miss.map(esc).join(', ')}`]);
      if (bgm?.present && !miss.length) {
        const from = [...new Set(exp.map((e) => e.folder).filter(Boolean))].join(', ');
        warn.push(['ok', `✅ Đủ file nhạc nền và hiệu ứng (đang đọc từ ${esc(from)}).`]);
      }
    }
    if (!overlays.length) warn.push(['', 'Chưa có overlay nào đang mở.']);
    for (const o of overlays) {
      const name = KIND_LABEL[o.kind] || o.kind;
      if (o.blocked) warn.push(['bad', `⚠️ ${name}: trình duyệt đang chặn tiếng. Bấm vào trang overlay, hoặc trong OBS: chuột phải nguồn → Interact → bấm nút 🔊.`]);
      if (o.voiceState === 'none' || o.voiceState === 'unsupported') warn.push(['', `⚠️ ${name}: không có giọng đọc vi-VN, overlay sẽ hiện chữ thay cho giọng đọc.`]);
      if (o.bgm === 'error') warn.push(['bad', `⚠️ ${name}: không phát được file nhạc nền ${esc(o.bgmFile)} (file hỏng hoặc sai định dạng).`]);
    }
    $('audioWarn').innerHTML = warn.map(([cls, t]) => `<div class="warn ${cls}">${t}</div>`).join('');

    $('overlayList').innerHTML = overlays
      .map((o) => {
        const sound = !o.enabled ? '🔇 tắt' : o.localMute ? '🔇 im lặng (chưa bật nghe thử)' : o.blocked ? '⛔ bị chặn' : '🔊 phát được';
        const voice =
          o.voiceState === 'ok' ? `${esc(o.voice)} (${esc(o.voiceLang)})`
          : o.voiceState === 'loading' ? 'đang dò…'
          : o.voiceState === 'unsupported' ? 'trình duyệt không hỗ trợ'
          : `không có vi-VN (máy có ${o.voicesCount} giọng)`;
        const sfxTotal = o.sfxLoaded.length + o.sfxMissing.length;
        return `<span>${esc(KIND_LABEL[o.kind] || o.kind)}</span><span>${sound} · nhạc nền: ${BGM_LABEL[o.bgm] || esc(o.bgm)} · hiệu ứng: ${o.sfxLoaded.length}/${sfxTotal} · giọng: ${voice}</span>`;
      })
      .join('');
  }

  // ---- Realtime ----
  const socket = io('/game');
  socket.on('connect', () => { $('dot').classList.add('on'); loadSave(); loadAudioFiles(); });
  socket.on('disconnect', () => $('dot').classList.remove('on'));
  socket.on('config', (c) => {
    const first = !config;
    config = c;
    fillQuick();
    fillAudio();
    loadAudioFiles();
    if (first || document.activeElement !== $('cfgJson')) $('cfgJson').value = JSON.stringify(c, null, 2);
  });
  socket.on('overlays', (list) => {
    overlays = Array.isArray(list) ? list : [];
    renderAudio();
  });
  socket.on('state', (s) => {
    clockOffset = s.serverNow - Date.now();
    const fishChanged = state && (s.totalFishStolen !== state.totalFishStolen || s.sessionCoins !== state.sessionCoins);
    state = s;
    render(s);
    if (fishChanged) loadSave();
  });
  socket.on('log', (e) => log(esc(e.text), '', e.time));
})();
