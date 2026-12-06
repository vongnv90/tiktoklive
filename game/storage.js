// ===============================================================
//  Đọc / ghi file JSON cho game: config.json và save.json
//  Không bao giờ để lỗi file làm sập server
// ===============================================================
import fs from 'node:fs';
import path from 'node:path';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Đọc file JSON. Trả về { data } hoặc { error } (không ném lỗi)
export function readJson(file) {
  try {
    if (!fs.existsSync(file)) return { missing: true };
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, ''); // bỏ BOM nếu sửa bằng Notepad
    return { data: JSON.parse(raw) };
  } catch (error) {
    return { error };
  }
}

// Ghi JSON an toàn: ghi ra file tạm rồi đổi tên, tránh file bị cụt khi tắt máy đột ngột
export function writeJson(file, data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    // Windows đôi khi khoá file (antivirus) -> ghi thẳng
    fs.writeFileSync(file, text, 'utf8');
    try { fs.unlinkSync(tmp); } catch {}
  }
}

// Gộp sâu: mảng và giá trị đơn bị thay thế, object được gộp từng khoá
export function deepMerge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(base[k], v);
  return out;
}

// Dùng config mặc định làm "khuôn": thiếu khoá -> lấy mặc định, sai kiểu / số âm -> lấy mặc định
export function sanitizeWithDefaults(def, input) {
  if (Array.isArray(def)) return Array.isArray(input) ? input : def;
  if (isPlainObject(def)) {
    const src = isPlainObject(input) ? input : {};
    const out = {};
    for (const k of Object.keys(def)) out[k] = sanitizeWithDefaults(def[k], src[k]);
    for (const k of Object.keys(src)) if (!(k in out)) out[k] = src[k]; // giữ khoá người dùng tự thêm
    return out;
  }
  if (typeof def === 'number') {
    const n = typeof input === 'string' && input.trim() === '' ? NaN : Number(input);
    return input !== null && input !== undefined && Number.isFinite(n) && n >= 0 ? n : def;
  }
  if (typeof def === 'boolean') return typeof input === 'boolean' ? input : def;
  if (typeof def === 'string') return typeof input === 'string' ? input : def;
  return input === undefined ? def : input;
}

// ---- Config ----------------------------------------------------
export function createConfigStore(dir) {
  const defaultFile = path.join(dir, 'config.default.json');
  const file = path.join(dir, 'config.json');
  const defRes = readJson(defaultFile);
  if (!defRes.data) throw new Error(`[game] Thiếu hoặc hỏng file ${defaultFile}`);
  const defaults = defRes.data;

  // Đọc config.json khi khởi động; hỏng thì dùng mặc định (giữ nguyên file để người dùng sửa)
  function load() {
    const res = readJson(file);
    if (res.missing) {
      writeJson(file, defaults);
      return structuredClone(defaults);
    }
    if (res.error) {
      console.warn(`[game] config.json bị lỗi (${res.error.message}) -> tạm dùng cấu hình mặc định`);
      return structuredClone(defaults);
    }
    return sanitizeWithDefaults(defaults, res.data);
  }

  // Lưu config mới: mode 'patch' gộp vào config hiện tại, 'replace' thay toàn bộ
  function save(current, input, mode = 'patch') {
    if (!isPlainObject(input)) throw new Error('Config phải là một object JSON');
    const next = sanitizeWithDefaults(defaults, mode === 'replace' ? input : deepMerge(current, input));
    writeJson(file, next);
    return next;
  }

  return { load, save, defaults, file };
}

// ---- Save (dữ liệu bền qua các buổi live) -----------------------
const DEFAULT_SAVE = () => ({ dogLevel: 1, totalFishStolen: 0, allTimeTopGifters: [] });

function cleanSave(d) {
  const s = DEFAULT_SAVE();
  if (!isPlainObject(d)) return s;
  s.dogLevel = Math.max(1, Math.floor(Number(d.dogLevel)) || 1);
  s.totalFishStolen = Math.max(0, Math.floor(Number(d.totalFishStolen)) || 0);
  if (Array.isArray(d.allTimeTopGifters)) {
    s.allTimeTopGifters = d.allTimeTopGifters
      .filter((g) => isPlainObject(g) && g.id && Number(g.coins) > 0)
      .map((g) => ({ id: String(g.id), user: String(g.user || g.id), coins: Number(g.coins) }));
  }
  return s;
}

export function createSaveStore(dir, debounceMs = 2000) {
  const file = path.join(dir, 'save.json');
  let timer = null;
  let getData = () => null;

  // Đọc save.json; thiếu/hỏng -> tạo mới, file hỏng được đổi tên để xem lại
  function load() {
    const res = readJson(file);
    if (res.data) return cleanSave(res.data);
    if (res.error) {
      const bad = path.join(dir, `save.corrupt-${Date.now()}.json`);
      try { fs.renameSync(file, bad); } catch {}
      console.warn(`[game] save.json bị hỏng (${res.error.message}) -> tạo mới. File cũ: ${path.basename(bad)}`);
    }
    const fresh = DEFAULT_SAVE();
    try { writeJson(file, fresh); } catch (e) { console.warn('[game] Không ghi được save.json:', e.message); }
    return fresh;
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    const data = getData();
    if (!data) return;
    try { writeJson(file, data); } catch (e) { console.warn('[game] Không ghi được save.json:', e.message); }
  }

  // Ghi trễ (debounce): nhiều thay đổi liên tiếp chỉ ghi 1 lần
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  }

  return {
    load,
    flush,
    schedule,
    file,
    bind(fn) { getData = fn; },
    setDebounce(ms) { debounceMs = ms; },
    get pending() { return timer !== null; },
  };
}
