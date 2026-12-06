// ===============================================================
//  Lõi game "Mèo Boss vs Chó Ngố"
//  Giữ toàn bộ trạng thái, luật chơi và các bộ hẹn giờ.
//  Phát sự kiện:  'change' (state đổi), 'fx' (hiệu ứng 1 lần),
//                 'log' (nhật ký cho dashboard), 'persist' (cần ghi save.json)
// ===============================================================
import { EventEmitter } from 'node:events';
import { normalizeText, buildCommandIndex } from './commands.js';

// Tư thế "bận": trong lúc này lệnh bình luận không tác động lên nhân vật
const CAT_BUSY = ['angry', 'chasing', 'eating'];
const DOG_BUSY = ['eating', 'running', 'begging', 'frozen'];
// Mèo đang canh (chặn lệnh "cho chó ăn")
const CAT_WATCHING = ['oneEye', 'awake'];
const EVENT_TYPES = ['mouse', 'doorbell', 'spill'];
const EVENT_TEXT = {
  mouse: { label: 'Chuột chạy qua!', hint: 'Bình luận "bắt chuột" để giúp Mèo Boss' },
  doorbell: { label: 'Chuông cửa reo!', hint: 'Mèo Boss giật mình, Chó Ngố nhân cơ hội tiến lên' },
  spill: { label: 'Đĩa cá bị đổ!', hint: 'Cả hai ngơ ngác nhìn đĩa cá' },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export class GameEngine extends EventEmitter {
  constructor(config, save) {
    super();
    this.timers = {};
    this.save = save; // { dogLevel, totalFishStolen, allTimeTopGifters } - lưu bền
    this.setConfig(config, { silent: true });
    this.resetSession({ silent: true });
  }

  get cfg() { return this._cfg; }

  // ---- Vòng đời ------------------------------------------------
  start() {
    clearInterval(this.loop);
    this.loop = setInterval(() => this.safe(() => this.tick()), 1000);
  }

  stop() {
    clearInterval(this.loop);
    this.clearAllTimers();
  }

  // Áp dụng config mới (khi khởi động hoặc khi dashboard lưu)
  setConfig(config, { silent = false } = {}) {
    const prev = this._cfg;
    this._cfg = config;
    this.cmdIndex = buildCommandIndex(config.commands);
    if (this.state) {
      this.state.dogStep = clamp(this.state.dogStep, 0, config.dog.maxStep);
      if (!prev || prev.randomEvents.intervalMs !== config.randomEvents.intervalMs || prev.randomEvents.enabled !== config.randomEvents.enabled) {
        this.nextRandomAt = Date.now() + config.randomEvents.intervalMs;
      }
    }
    if (!silent) this.changed();
  }

  // Reset buổi live: giữ dogLevel / tổng cá trộm / vinh danh mọi thời đại
  resetSession({ silent = false } = {}) {
    this.clearAllTimers();
    const c = this.cfg;
    const now = Date.now();
    this.state = {
      catState: 'sleeping',
      dogStep: 0,
      dogState: 'sitting',
      catFullness: clamp(c.start.catFullness, 0, 100),
      dogHunger: clamp(c.start.dogHunger, 0, 100),
      fishStolenCount: 0,
      dogLevel: this.save.dogLevel,
      sessionCoins: 0,
      goalCoins: Math.max(1, c.goal.initialCoins),
      topGifters: [],
      topCommanders: [],
      currentEvent: null,
      catHungry: false, // mèo đói (độ no = 0) -> thức đòi ăn
      plate: 'full', // full | empty | spilled
    };
    this.gifters = new Map();
    this.commanders = new Map();
    this.userLastCmd = new Map();
    this.cooldownUntil = {};
    this.sceneUntil = 0; // khoá cảnh (đĩa đổ): lệnh không tác động
    this.pendingFeast = false; // đạt mục tiêu xu -> chó ăn no khi rảnh
    this.mouseUsers = new Set();
    this.lastBioTick = now;
    this.lastAutoStep = 0;
    this.lastCleanup = now;
    this.nextRandomAt = now + c.randomEvents.intervalMs;
    if (!silent) {
      this.log('Đã reset buổi live');
      this.changed();
    }
  }

  // ---- Tiện ích nội bộ ------------------------------------------
  safe(fn) {
    try { return fn(); } catch (e) { console.error('[game] Lỗi:', e); }
  }

  changed() { this.emit('change'); }

  fx(type, payload = {}) { this.emit('fx', { type, time: Date.now(), ...payload }); }

  log(text) { this.emit('log', { time: Date.now(), text }); }

  persist() { this.emit('persist'); }

  // Hẹn giờ theo khoá: đặt lại cùng khoá sẽ huỷ hẹn giờ cũ
  later(key, ms, fn) {
    clearTimeout(this.timers[key]);
    this.timers[key] = setTimeout(() => {
      delete this.timers[key];
      this.safe(fn);
    }, Math.max(0, ms));
  }

  cancel(key) {
    clearTimeout(this.timers[key]);
    delete this.timers[key];
  }

  clearAllTimers() {
    for (const k of Object.keys(this.timers)) clearTimeout(this.timers[k]);
    this.timers = {};
  }

  // ---- Tư thế nhân vật ------------------------------------------
  catBase() { return this.state.catHungry ? 'awake' : 'sleeping'; }

  // Đặt tư thế mèo; ms > 0 thì tự về tư thế nền sau ms
  setCat(pose, ms = 0) {
    this.state.catState = pose;
    if (ms > 0) this.later('cat', ms, () => this.setCat(this.catBase()));
    else this.cancel('cat');
    this.changed();
  }

  // Đặt tư thế chó; ms > 0 thì sau ms gọi then() (mặc định: về ngồi / ăn mừng)
  setDog(pose, ms = 0, then) {
    this.state.dogState = pose;
    if (ms > 0) this.later('dog', ms, then || (() => this.dogIdle()));
    else this.cancel('dog');
    this.changed();
  }

  // Chó rảnh: nếu đang chờ "ăn no" (đạt mục tiêu) thì ăn, không thì ngồi
  dogIdle() {
    if (this.pendingFeast) return this.startFeast();
    this.setDog('sitting');
  }

  catBusy(now = Date.now()) { return CAT_BUSY.includes(this.state.catState) || now < this.sceneUntil; }
  dogBusy(now = Date.now()) { return DOG_BUSY.includes(this.state.dogState) || now < this.sceneUntil; }

  // Mèo hết đói (được ăn / có quà) -> về ngủ nếu đang thức vì đói
  clearCatHunger() {
    if (!this.state.catHungry) return;
    this.state.catHungry = false;
    if (this.state.catState === 'awake' && !this.timers.cat) this.setCat('sleeping');
  }

  // ---- Bình luận ------------------------------------------------
  // Xử lý 1 bình luận. Trả về { command, accepted, reason?, detail? }
  handleChat(user, text) {
    const norm = normalizeText(text);
    const cmd = this.cmdIndex.get(norm);
    if (!cmd) return { command: null, accepted: false, reason: 'notCommand', normalized: norm };
    const now = Date.now();
    const def = this.cfg.commands[cmd] || {};
    const reject = (reason) => ({ command: cmd, accepted: false, reason, normalized: norm });

    if (cmd === 'catchMouse') return this.catchMouse(user, def, norm);

    // Chống spam cá nhân: mỗi người 1 lệnh / perUserCooldownMs
    const last = this.userLastCmd.get(user.id) || 0;
    if (now - last < this.cfg.perUserCooldownMs) return reject('userCooldown');
    // Hồi chiêu toàn cục của từng lệnh
    if (now < (this.cooldownUntil[cmd] || 0)) return reject('globalCooldown');

    const out = this.runCommand(cmd, def, user, now);
    if (!out.ok) return reject(out.reason);

    this.userLastCmd.set(user.id, now);
    this.cooldownUntil[cmd] = now + (def.cooldownMs || 0);
    this.fx('bubble', { user: user.id, name: user.name, text: def.label || norm, command: cmd });
    this.log(`@${user.id}: ${def.label || norm} -> ${out.detail}`);
    this.changed();
    return { command: cmd, accepted: true, detail: out.detail, normalized: norm };
  }

  // Thực thi hiệu ứng của lệnh. Trả về { ok, reason?, detail? }
  runCommand(cmd, def, user, now) {
    const s = this.state;
    switch (cmd) {
      case 'feedDog': {
        if (this.dogBusy(now)) return { ok: false, reason: 'busy' };
        s.dogHunger = clamp(s.dogHunger + def.hungerAdd, 0, 100);
        const detail = this.advanceDog({ by: def.stepAdd });
        this.countCommander(user);
        return { ok: true, detail };
      }
      case 'catSleep': {
        if (this.catBusy(now)) return { ok: false, reason: 'busy' };
        if (s.catHungry) return { ok: true, detail: 'mèo đói quá, không chịu ngủ' };
        if (CAT_WATCHING.includes(s.catState)) this.setCat('sleeping');
        return { ok: true, detail: 'mèo ngủ' };
      }
      case 'catWake': {
        if (this.catBusy(now)) return { ok: false, reason: 'busy' };
        if (s.catState === 'awake') return { ok: true, detail: 'mèo đã thức sẵn' };
        this.setCat('oneEye', def.oneEyeMs); // gọi lại sẽ gia hạn thêm oneEyeMs
        return { ok: true, detail: 'mèo hé một mắt canh cá' };
      }
      case 'catEat': {
        if (this.catBusy(now)) return { ok: false, reason: 'busy' };
        s.catFullness = clamp(s.catFullness + def.fullnessAdd, 0, 100);
        s.catHungry = false;
        this.setCat('eating', def.eatMs);
        return { ok: true, detail: `mèo ăn, độ no ${s.catFullness}` };
      }
      default:
        return { ok: false, reason: 'unknownCommand' };
    }
  }

  // Đếm lệnh "cho chó ăn" hợp lệ cho bảng vinh danh
  countCommander(user) {
    const c = this.commanders.get(user.id) || { id: user.id, user: user.name, count: 0 };
    c.user = user.name;
    c.count += 1;
    this.commanders.set(user.id, c);
    this.state.topCommanders = [...this.commanders.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, this.cfg.overlay.topCount)
      .map(({ id, user: name, count }) => ({ id, user: name, count }));
  }

  // ---- Di chuyển chó ----------------------------------------------
  // Chó tiến `by` bước. Mèo đang canh -> chó bị chặn (đơ người, lùi lại)
  advanceDog({ by = 1, ignoreCat = false, capBelowMax = false } = {}) {
    const s = this.state;
    const max = this.cfg.dog.maxStep;
    const feed = this.cfg.commands.feedDog;
    if (!ignoreCat && CAT_WATCHING.includes(s.catState)) {
      s.dogStep = Math.max(0, s.dogStep - feed.blockedStepBack);
      this.setDog('frozen', feed.blockedFrozenMs);
      this.fx('blocked');
      return 'bị mèo chặn, chó đơ người và lùi lại';
    }
    const limit = capBelowMax ? max - 1 : max;
    s.dogStep = Math.max(s.dogStep, Math.min(limit, s.dogStep + by));
    this.setDog('sneaking', feed.sneakMs);
    if (s.dogStep >= max) return this.reachPlate();
    return `chó rón rén tới bước ${s.dogStep}/${max}`;
  }

  // Chó chạm đĩa cá: mèo ngủ -> trộm thành công; mèo không ngủ -> bị bắt quả tang
  reachPlate() {
    const s = this.state;
    const st = this.cfg.steal;
    if (s.catState === 'sleeping') {
      s.dogHunger = clamp(s.dogHunger - st.hungerReduce, 0, 100);
      s.plate = 'empty';
      this.setDog('eating', st.eatMs);
      // Hẹn giờ riêng cho đĩa cá: không bị huỷ khi tư thế chó đổi giữa chừng
      this.later('plate', st.eatMs, () => {
        s.plate = 'full';
        s.dogStep = 0;
        this.changed();
      });
      this.recordFish();
      this.fx('steal');
      this.log('Chó Ngố trộm cá thành công!');
      return 'trộm cá thành công';
    }
    s.dogStep = 0;
    this.setDog('frozen', st.caughtFrozenMs, () => this.setDog('begging', st.caughtBegMs));
    this.fx('caught');
    this.log('Mèo Boss bắt quả tang Chó Ngố!');
    return 'bị mèo bắt quả tang';
  }

  // Cộng 1 lần trộm cá (buổi live + cộng dồn bền), kiểm tra lên cấp
  recordFish() {
    const s = this.state;
    s.fishStolenCount += 1;
    this.save.totalFishStolen += 1;
    const level = 1 + Math.floor(this.save.totalFishStolen / Math.max(1, this.cfg.leveling.fishPerLevel));
    if (level > this.save.dogLevel) {
      this.save.dogLevel = level;
      s.dogLevel = level;
      const acc = this.cfg.leveling.accessories.filter((a) => a.level === level);
      this.fx('levelUp', { level, accessories: acc, ms: this.cfg.leveling.spotlightMs });
      this.log(`Chó Ngố lên cấp ${level}!`);
      console.log(`[game] Chó Ngố lên cấp ${level}`);
    }
    this.persist();
  }

  // ---- Quà tặng -------------------------------------------------
  // gift = { name, count, coins } (coins = tổng xu của cả combo)
  handleGift(user, gift) {
    const s = this.state;
    const g = this.cfg.gifts;
    const coins = Math.max(0, Math.round(Number(gift.coins) || 0));
    const count = Math.max(1, Number(gift.count) || 1);
    if (coins <= 0) return { tier: null, coins: 0, reason: 'zeroValue' };

    const basis = g.tierBasis === 'unit' ? coins / count : coins;
    const tier = basis >= g.largeMin ? 'large' : basis >= g.mediumMin ? 'medium' : basis >= g.smallMin ? 'small' : null;
    const name = user.name || user.id;
    const giftName = gift.name || 'quà';

    s.sessionCoins += coins;
    this.addGifter(user, coins);
    // Có quà -> mèo được cho ăn, hết đói
    s.catFullness = clamp(s.catFullness + g.catFullnessAdd, 0, 100);
    this.clearCatHunger();

    if (tier === 'small') {
      // Ném miếng cá nhỏ cho chó
      s.dogHunger = clamp(s.dogHunger - g.small.hungerReduce, 0, 100);
      this.setDog('eating', g.small.eatMs);
      this.fx('smallGift', { name, giftName, count, coins });
    } else if (tier === 'medium') {
      // Chó trộm cả con cá, mèo đuổi theo
      s.dogStep = 0;
      s.plate = 'empty';
      this.setDog('running', g.medium.runMs);
      this.setCat('chasing', g.medium.runMs);
      this.later('plate', g.medium.runMs, () => {
        s.plate = 'full';
        this.changed();
      });
      this.recordFish();
      this.fx('mediumGift', { name, giftName, count, coins });
    } else if (tier === 'large') {
      // Boss nổi giận: mèo chống nạnh, chó quỳ xin lỗi, pháo giấy, tên người tặng hiện to
      this.setCat('angry', g.large.angryMs);
      this.setDog('begging', g.large.angryMs);
      this.fx('largeGift', { name, giftName, count, coins, ms: g.large.spotlightMs });
    }
    this.log(`🎁 ${name} tặng ${giftName} x${count} (${coins} xu) -> ${tier ? 'quà ' + { small: 'nhỏ', medium: 'vừa', large: 'lớn' }[tier] : 'chỉ cộng xu'}`);

    this.checkGoal();
    this.persist();
    this.changed();
    return { tier, coins };
  }

  // Cập nhật bảng vinh danh buổi live + mọi thời đại
  addGifter(user, coins) {
    const top = this.cfg.overlay.topCount;
    const g = this.gifters.get(user.id) || { id: user.id, user: user.name, coins: 0 };
    g.user = user.name || user.id;
    g.coins += coins;
    this.gifters.set(user.id, g);
    this.state.topGifters = [...this.gifters.values()]
      .sort((a, b) => b.coins - a.coins)
      .slice(0, top)
      .map(({ id, user: name, coins: c }) => ({ id, user: name, coins: c }));

    const all = this.save.allTimeTopGifters;
    const a = all.find((x) => x.id === user.id);
    if (a) {
      a.coins += coins;
      a.user = g.user;
    } else all.push({ id: user.id, user: g.user, coins });
    all.sort((x, y) => y.coins - x.coins);
    if (all.length > 100) all.length = 100;
  }

  // Đạt mục tiêu xu -> ăn mừng, chó ăn no, nâng mục tiêu
  checkGoal() {
    const s = this.state;
    const goal = this.cfg.goal;
    let guard = 0;
    while (s.sessionCoins >= s.goalCoins && guard++ < 50) {
      const reached = s.goalCoins;
      s.goalCoins += Math.max(1, goal.increment);
      s.dogHunger = 0;
      this.pendingFeast = true;
      this.fx('goal', { goal: reached, next: s.goalCoins, ms: goal.spotlightMs });
      this.log(`🎉 Đạt mục tiêu ${reached} xu! Mục tiêu mới: ${s.goalCoins} xu`);
      console.log(`[game] Đạt mục tiêu ${reached} xu`);
    }
    if (this.pendingFeast && !this.dogBusy()) this.startFeast();
  }

  // Đặt mục tiêu xu cho buổi hiện tại (từ dashboard)
  setGoal(value) {
    const v = Math.max(1, Math.floor(Number(value)) || 0);
    if (!v) return false;
    this.state.goalCoins = v;
    this.checkGoal();
    this.changed();
    return true;
  }

  startFeast() {
    this.pendingFeast = false;
    this.state.dogHunger = 0;
    this.setDog('eating', this.cfg.goal.feastMs);
  }

  // ---- Sự kiện ngẫu nhiên ---------------------------------------
  triggerEvent(type) {
    if (!EVENT_TYPES.includes(type)) return false;
    const s = this.state;
    const r = this.cfg.randomEvents;
    const now = Date.now();
    if (s.currentEvent) this.endEvent('replaced');
    const base = { type, ...EVENT_TEXT[type], startedAt: now };

    if (type === 'mouse') {
      this.mouseUsers = new Set();
      s.currentEvent = { ...base, endsAt: now + r.mouse.durationMs, progress: { count: 0, required: r.mouse.requiredUsers } };
      this.later('event', r.mouse.durationMs, () => this.endEvent('timeout'));
    } else if (type === 'doorbell') {
      s.currentEvent = { ...base, endsAt: now + r.doorbell.awakeMs };
      this.setCat('awake', r.doorbell.awakeMs);
      // Chó nhân cơ hội tiến lên (dừng trước đĩa 1 bước, để khán giả hoàn thành)
      if (!this.dogBusy(now)) this.advanceDog({ by: r.doorbell.dogStepAdd, ignoreCat: true, capBelowMax: true });
      this.later('event', r.doorbell.awakeMs, () => this.endEvent('done'));
    } else if (type === 'spill') {
      s.currentEvent = { ...base, endsAt: now + r.spill.lookMs };
      s.dogStep = 0;
      s.plate = 'spilled';
      this.sceneUntil = now + r.spill.lookMs;
      this.setDog('sitting');
      this.setCat('awake', r.spill.lookMs);
      this.later('plate', r.spill.lookMs, () => {
        s.plate = 'full';
        this.changed();
      });
      this.later('event', r.spill.lookMs, () => this.endEvent('done'));
    }
    this.fx('event', { eventType: type });
    this.log(`⚡ Sự kiện: ${EVENT_TEXT[type].label}`);
    this.changed();
    return true;
  }

  // Lệnh "bắt chuột" trong lúc có sự kiện chuột (đếm người khác nhau)
  catchMouse(user, def, norm) {
    const ev = this.state.currentEvent;
    const base = { command: 'catchMouse', normalized: norm };
    if (!ev || ev.type !== 'mouse') return { ...base, accepted: false, reason: 'noEvent' };
    if (this.mouseUsers.has(user.id)) return { ...base, accepted: false, reason: 'duplicate' };
    this.mouseUsers.add(user.id);
    ev.progress.count = this.mouseUsers.size;
    this.fx('bubble', { user: user.id, name: user.name, text: def.label || norm, command: 'catchMouse' });
    if (ev.progress.count >= ev.progress.required) this.endEvent('success');
    this.changed();
    return { ...base, accepted: true, detail: `bắt chuột ${ev.progress.count}/${ev.progress.required}` };
  }

  endEvent(result) {
    const s = this.state;
    const ev = s.currentEvent;
    if (!ev) return;
    this.cancel('event');
    s.currentEvent = null;
    if (ev.type === 'mouse') {
      const m = this.cfg.randomEvents.mouse;
      if (result === 'success') {
        s.catFullness = clamp(s.catFullness + m.fullnessAdd, 0, 100);
        this.clearCatHunger();
        this.setCat('chasing', m.catchMs);
        this.fx('mouseResult', { success: true });
        this.log('🐭 Mèo Boss bắt được chuột!');
      } else if (result === 'timeout') {
        this.fx('mouseResult', { success: false });
        this.log('🐭 Chuột chạy mất rồi!');
      }
    }
    this.changed();
  }

  // ---- Vòng lặp 1 giây: nhịp sinh học, chó đói tự đi, sự kiện tự động ----
  tick() {
    const now = Date.now();
    const s = this.state;
    const b = this.cfg.biorhythm;
    let dirty = false;

    // Nhịp sinh học: mèo đói dần, chó thèm dần
    if (now - this.lastBioTick >= b.tickMs) {
      this.lastBioTick = now;
      s.catFullness = clamp(s.catFullness - b.catFullnessDecay, 0, 100);
      s.dogHunger = clamp(s.dogHunger + b.dogHungerGain, 0, 100);
      dirty = true;
    }

    // Mèo hết no -> tự dậy đòi ăn cho tới khi có "mèo ăn" hoặc quà
    if (s.catFullness <= 0 && !s.catHungry) {
      s.catHungry = true;
      if (!this.catBusy(now)) this.setCat('awake');
      this.fx('catHungry');
      this.log('😾 Mèo Boss đói, thức dậy đòi ăn');
      dirty = true;
    }

    // Chó thèm tối đa -> tự rón rén 1 bước mỗi hungryDogStepMs
    if (s.dogHunger >= 100) {
      if (!this.lastAutoStep) this.lastAutoStep = now;
      else if (now - this.lastAutoStep >= b.hungryDogStepMs) {
        this.lastAutoStep = now;
        if (!this.dogBusy(now)) {
          const detail = this.advanceDog({ by: 1 });
          this.log(`🐶 Chó thèm quá, tự đi: ${detail}`);
        }
      }
    } else this.lastAutoStep = 0;

    // Đạt mục tiêu khi chó đang bận -> cho ăn khi rảnh
    if (this.pendingFeast && !this.dogBusy(now)) this.startFeast();

    // Sự kiện ngẫu nhiên định kỳ
    const r = this.cfg.randomEvents;
    if (r.enabled && now >= this.nextRandomAt) {
      const types = (r.types || []).filter((t) => EVENT_TYPES.includes(t));
      if (!types.length) this.nextRandomAt = now + r.intervalMs;
      else if (s.currentEvent || this.catBusy(now) || this.dogBusy(now)) this.nextRandomAt = now + 5000; // đang bận, thử lại sau
      else {
        this.nextRandomAt = now + r.intervalMs;
        this.triggerEvent(pick(types));
      }
    }

    // Dọn bộ nhớ chống spam
    if (now - this.lastCleanup > 30_000) {
      this.lastCleanup = now;
      for (const [id, t] of this.userLastCmd) if (now - t > 60_000) this.userLastCmd.delete(id);
    }

    if (dirty) this.changed();
  }

  // ---- Điều khiển thủ công từ dashboard -------------------------
  adminAction(action) {
    const s = this.state;
    const now = Date.now();
    switch (action) {
      case 'catSleep':
        this.setCat('sleeping'); // ép ngủ (kể cả khi đang đói)
        return 'Mèo ngủ';
      case 'catWake':
        this.setCat('oneEye', this.cfg.commands.catWake.oneEyeMs);
        return 'Mèo hé một mắt';
      case 'catEat':
        s.catFullness = clamp(s.catFullness + this.cfg.commands.catEat.fullnessAdd, 0, 100);
        s.catHungry = false;
        this.setCat('eating', this.cfg.commands.catEat.eatMs);
        return 'Mèo ăn';
      case 'dogStep':
        if (this.dogBusy(now)) return 'Chó đang bận, thử lại sau';
        return 'Chó tiến 1 bước: ' + this.advanceDog({ by: 1, ignoreCat: true });
      case 'resetSession':
        this.resetSession();
        return 'Đã reset buổi live';
      case 'event:mouse':
      case 'event:doorbell':
      case 'event:spill':
        this.triggerEvent(action.slice(6));
        return 'Đã kích hoạt sự kiện ' + EVENT_TEXT[action.slice(6)].label;
      case 'event:end':
        this.endEvent('cancelled');
        return 'Đã kết thúc sự kiện';
      default:
        return null;
    }
  }

  // ---- Dữ liệu gửi ra ngoài -------------------------------------
  publicState() {
    const s = this.state;
    return {
      ...s,
      currentEvent: s.currentEvent ? { ...s.currentEvent, progress: s.currentEvent.progress && { ...s.currentEvent.progress } } : null,
      totalFishStolen: this.save.totalFishStolen,
      accessories: this.cfg.leveling.accessories.filter((a) => a.level <= s.dogLevel),
      maxStep: this.cfg.dog.maxStep,
      randomEventsEnabled: this.cfg.randomEvents.enabled,
      nextRandomAt: this.nextRandomAt,
      cooldownUntil: { ...this.cooldownUntil },
      serverNow: Date.now(),
    };
  }

  getSaveData() {
    return {
      dogLevel: this.save.dogLevel,
      totalFishStolen: this.save.totalFishStolen,
      allTimeTopGifters: this.save.allTimeTopGifters,
    };
  }
}
