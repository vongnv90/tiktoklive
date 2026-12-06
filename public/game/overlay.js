// ===============================================================
//  Overlay game "Mèo Boss vs Chó Ngố"
//  Nhận state / fx từ namespace Socket.IO '/game' và vẽ lên khung 720x1280
// ===============================================================
(() => {
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.get('preview') === '1';
  const W = 720, H = 1280;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Giữ khung 720x1280 đúng tỉ lệ 9:16, co giãn vừa cửa sổ và căn giữa
  if (PREVIEW) document.body.classList.add('preview');
  function fitStage() {
    const pad = PREVIEW ? 16 : 0;
    const s = Math.max(0.01, Math.min((innerWidth - pad * 2) / W, (innerHeight - pad * 2) / H));
    stage.style.transform = `translate(${(innerWidth - W * s) / 2}px, ${(innerHeight - H * s) / 2}px) scale(${s})`;
  }
  addEventListener('resize', fitStage);
  fitStage();

  // ---- Nhân vật placeholder vẽ bằng SVG (dùng khi chưa có ảnh PNG) ----
  // Mèo cam đeo nơ đen, nhìn sang trái (về phía đĩa cá)
  const CAT_SVG = `
  <svg viewBox="0 0 240 200" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg">
    <path d="M205 160 C245 150 240 100 212 98" fill="none" stroke="#e07b22" stroke-width="17" stroke-linecap="round"/>
    <ellipse cx="140" cy="150" rx="82" ry="44" fill="#f39a3d"/>
    <path d="M128 110 q9 18 0 38 M158 108 q9 20 0 42 M188 116 q8 18 0 34" stroke="#d9741f" stroke-width="8" fill="none" stroke-linecap="round"/>
    <ellipse cx="74" cy="186" rx="21" ry="12" fill="#ffd8ae"/>
    <ellipse cx="112" cy="188" rx="21" ry="12" fill="#ffd8ae"/>
    <g class="c-ears">
      <path d="M38 74 L44 20 L82 52 Z" fill="#f39a3d"/><path d="M48 64 L51 34 L72 52 Z" fill="#ffb3c1"/>
      <path d="M94 52 L130 22 L134 78 Z" fill="#f39a3d"/><path d="M103 54 L126 36 L127 68 Z" fill="#ffb3c1"/>
    </g>
    <circle cx="86" cy="98" r="54" fill="#f6a347"/>
    <path d="M74 50 v15 M86 47 v18 M98 50 v15" stroke="#d9741f" stroke-width="6" stroke-linecap="round"/>
    <ellipse cx="84" cy="120" rx="30" ry="19" fill="#ffe4c4"/>
    <path d="M78 108 h12 l-6 7 z" fill="#ff8fa3"/>
    <path d="M56 118 h-32 M56 126 l-30 8 M112 118 h30 M112 126 l28 8" stroke="#7a4a1f" stroke-width="2.6" stroke-linecap="round"/>
    <g class="eyes e-closed"><path d="M54 92 q11 9 22 0 M93 92 q11 9 22 0" stroke="#3a2412" stroke-width="5" fill="none" stroke-linecap="round"/></g>
    <g class="eyes e-one">
      <ellipse cx="65" cy="90" rx="11" ry="13" fill="#9be15d" stroke="#3a2412" stroke-width="2.5"/><ellipse cx="65" cy="90" rx="3.5" ry="10" fill="#1d1d1d"/>
      <path d="M93 92 q11 9 22 0" stroke="#3a2412" stroke-width="5" fill="none" stroke-linecap="round"/>
    </g>
    <g class="eyes e-open">
      <ellipse cx="65" cy="90" rx="11" ry="13" fill="#9be15d" stroke="#3a2412" stroke-width="2.5"/><ellipse cx="65" cy="90" rx="3.5" ry="10" fill="#1d1d1d"/>
      <ellipse cx="104" cy="90" rx="11" ry="13" fill="#9be15d" stroke="#3a2412" stroke-width="2.5"/><ellipse cx="104" cy="90" rx="3.5" ry="10" fill="#1d1d1d"/>
    </g>
    <g class="eyes e-angry">
      <ellipse cx="65" cy="92" rx="11" ry="11" fill="#ffe14d" stroke="#3a2412" stroke-width="2.5"/><ellipse cx="65" cy="92" rx="3" ry="9" fill="#1d1d1d"/>
      <ellipse cx="104" cy="92" rx="11" ry="11" fill="#ffe14d" stroke="#3a2412" stroke-width="2.5"/><ellipse cx="104" cy="92" rx="3" ry="9" fill="#1d1d1d"/>
      <path d="M50 74 l28 11 M119 74 l-28 11" stroke="#3a2412" stroke-width="7" stroke-linecap="round"/>
    </g>
    <g class="eyes e-happy"><path d="M54 95 q11 -12 22 0 M93 95 q11 -12 22 0" stroke="#3a2412" stroke-width="5" fill="none" stroke-linecap="round"/></g>
    <g class="mouth m-calm"><path d="M74 119 q5 6 10 0 q5 6 10 0" stroke="#7a4a1f" stroke-width="3" fill="none" stroke-linecap="round"/></g>
    <g class="mouth m-open"><ellipse cx="84" cy="126" rx="10" ry="8" fill="#a0303f"/></g>
    <g class="mouth m-angry"><path d="M68 132 q16 -16 32 0 z" fill="#a0303f"/><path d="M72 126 l3 6 l3 -6 z M90 126 l3 6 l3 -6 z" fill="#fff"/></g>
    <g transform="translate(118 146)">
      <path d="M0 0 L-24 -15 L-24 15 Z" fill="#111"/><path d="M0 0 L24 -15 L24 15 Z" fill="#111"/><circle r="8" fill="#333"/>
    </g>
  </svg>`;

  // Chó nâu tai dài, nhìn sang phải (về phía đĩa cá)
  const DOG_SVG = `
  <svg viewBox="0 0 200 180" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg">
    <path d="M36 122 q-30 -6 -24 -42" stroke="#8a5523" stroke-width="13" fill="none" stroke-linecap="round"/>
    <ellipse cx="84" cy="130" rx="56" ry="38" fill="#a8692f"/>
    <rect x="46" y="146" width="21" height="31" rx="10" fill="#93592a"/>
    <ellipse cx="114" cy="132" rx="22" ry="28" fill="#dcaa72"/>
    <rect x="98" y="148" width="20" height="30" rx="10" fill="#93592a"/>
    <rect x="122" y="148" width="20" height="30" rx="10" fill="#a8692f"/>
    <ellipse cx="156" cy="38" rx="12" ry="24" fill="#5e3815" transform="rotate(35 156 38)"/>
    <ellipse cx="132" cy="64" rx="44" ry="40" fill="#b37638"/>
    <ellipse cx="166" cy="84" rx="26" ry="18" fill="#e4b47c"/>
    <ellipse cx="186" cy="76" rx="9" ry="7" fill="#222"/>
    <ellipse cx="101" cy="82" rx="15" ry="37" fill="#6e4219" transform="rotate(14 101 82)"/>
    <g class="eyes e-normal">
      <circle cx="126" cy="56" r="7" fill="#1d1d1d"/><circle cx="152" cy="54" r="7" fill="#1d1d1d"/>
      <circle cx="128" cy="53" r="2.3" fill="#fff"/><circle cx="154" cy="51" r="2.3" fill="#fff"/>
    </g>
    <g class="eyes e-sneak">
      <circle cx="129" cy="57" r="6" fill="#1d1d1d"/><circle cx="155" cy="55" r="6" fill="#1d1d1d"/>
      <path d="M117 52 h18 M143 50 h18" stroke="#8a5523" stroke-width="7" stroke-linecap="round"/>
    </g>
    <g class="eyes e-wide">
      <circle cx="126" cy="54" r="12" fill="#fff" stroke="#1d1d1d" stroke-width="2.5"/><circle cx="126" cy="54" r="3.5" fill="#1d1d1d"/>
      <circle cx="154" cy="52" r="12" fill="#fff" stroke="#1d1d1d" stroke-width="2.5"/><circle cx="154" cy="52" r="3.5" fill="#1d1d1d"/>
    </g>
    <g class="eyes e-happy"><path d="M118 58 q8 -10 16 0 M144 56 q8 -10 16 0" stroke="#1d1d1d" stroke-width="4.5" fill="none" stroke-linecap="round"/></g>
    <g class="eyes e-sad">
      <circle cx="126" cy="57" r="9" fill="#1d1d1d"/><circle cx="153" cy="55" r="9" fill="#1d1d1d"/>
      <circle cx="129" cy="53" r="3.5" fill="#fff"/><circle cx="156" cy="51" r="3.5" fill="#fff"/><circle cx="123" cy="61" r="1.8" fill="#fff"/><circle cx="150" cy="59" r="1.8" fill="#fff"/>
      <path d="M116 42 l14 -5 M164 40 l-14 -5" stroke="#5e3815" stroke-width="4" stroke-linecap="round"/>
    </g>
    <g class="mouth m-smile"><path d="M166 95 q9 7 18 -2" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/></g>
    <g class="mouth m-open"><ellipse cx="176" cy="98" rx="10" ry="8" fill="#7a2030"/></g>
    <g class="mouth m-tongue"><path d="M166 95 q9 7 18 -2" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M170 98 q5 20 12 0 z" fill="#ff7a93"/></g>
    <g class="mouth m-o"><ellipse cx="176" cy="99" rx="5" ry="6" fill="#3a2412"/></g>
  </svg>`;

  const PLATE_SVG = `
  <svg viewBox="0 0 180 95" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="90" cy="70" rx="86" ry="22" fill="#1f4f86"/>
    <ellipse cx="90" cy="64" rx="86" ry="24" fill="#eef5fd" stroke="#2b6cb0" stroke-width="5"/>
    <ellipse cx="90" cy="64" rx="58" ry="13" fill="#d2e3f5"/>
    <g class="fish">
      <path d="M36 52 Q74 18 120 46 Q74 74 36 52 Z" fill="#86b3cf" stroke="#3d6e8c" stroke-width="3"/>
      <path d="M118 46 L150 26 L143 48 L151 70 Z" fill="#86b3cf" stroke="#3d6e8c" stroke-width="3"/>
      <circle cx="54" cy="46" r="4.5" fill="#1d1d1d"/>
      <path d="M76 36 q6 11 0 24 M90 36 q6 11 0 24" stroke="#3d6e8c" stroke-width="3" fill="none"/>
    </g>
  </svg>`;

  const CUSHION_SVG = `
  <svg viewBox="0 0 290 125" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="145" cy="108" rx="140" ry="16" fill="rgba(0,0,0,.28)"/>
    <path d="M14 70 Q8 30 60 28 L230 28 Q284 30 276 70 Q284 110 230 110 L60 110 Q6 110 14 70 Z" fill="#8e44ad"/>
    <path d="M32 64 Q32 42 68 42 L222 42 Q260 42 258 64" stroke="#b673d9" stroke-width="10" fill="none" stroke-linecap="round"/>
    <circle cx="20" cy="36" r="10" fill="#f1c40f"/><circle cx="270" cy="36" r="10" fill="#f1c40f"/>
    <circle cx="20" cy="104" r="10" fill="#f1c40f"/><circle cx="270" cy="104" r="10" fill="#f1c40f"/>
  </svg>`;

  // ---- Biến toàn cục ----
  let cfg = null;
  let state = null;
  let prev = {};
  let clockOffset = 0; // giờ server - giờ trình duyệt
  // Ảnh thật đã xử lý: tên file -> { src (blob URL), aspect (rộng/cao) }
  const images = new Map();
  const SVG_ASPECT = { cat: 240 / 200, dog: 200 / 180, plate: 180 / 95, cushion: 290 / 125 };

  // Lớp ảnh: SVG dự phòng + <img> (ưu tiên khi có ảnh thật)
  function setupLayer(node, svg) { node.innerHTML = svg + '<img alt="" style="display:none">'; }
  setupLayer($('catSprite'), CAT_SVG);
  setupLayer($('dogSprite'), DOG_SVG);
  setupLayer($('plate'), PLATE_SVG);
  setupLayer($('cushion'), CUSHION_SVG);

  // Hiện ảnh thật nếu có, không thì hiện SVG. Trả về tỉ lệ khung hình đang hiển thị
  function useImage(node, file, svgAspect) {
    const img = node.querySelector('img');
    const svg = node.querySelector('svg');
    const pic = file && images.get(file);
    if (pic) {
      if (img.getAttribute('src') !== pic.src) img.src = pic.src;
      img.style.display = 'block';
      svg.style.display = 'none';
      node.classList.add('has-img');
      return pic.aspect;
    }
    img.style.display = 'none';
    svg.style.display = 'block';
    node.classList.remove('has-img');
    return svgAspect;
  }

  const assetFile = (actor, pose) => cfg?.overlay.assets?.[actor]?.[pose];
  const usingImage = (actor, pose) => images.has(assetFile(actor, pose));
  // Ảnh mèo của tư thế này đã vẽ sẵn cái đệm?
  const catImageHasCushion = () => usingImage('cat', state.catState) && (cfg.overlay.catPosesWithCushion || []).includes(state.catState);

  let dogAspect = SVG_ASPECT.dog;
  function refreshImages() {
    if (!cfg || !state) return;
    const a = cfg.overlay.assets || {};
    const catAspect = useImage($('catSprite'), a.cat?.[state.catState], SVG_ASPECT.cat);
    dogAspect = useImage($('dogSprite'), a.dog?.[state.dogState], SVG_ASPECT.dog);
    // Biểu tượng cảm xúc bám theo đỉnh hình đang hiển thị (ảnh rộng thì thấp xuống)
    $('catMood').style.top = contentRect('cat', catAspect).top - 34 + 'px';
    $('dogMood').style.top = contentRect('dog', dogAspect).top - 34 + 'px';
    useImage($('plate'), a.plate, SVG_ASPECT.plate);
    useImage($('cushion'), a.cushion, SVG_ASPECT.cushion);
    $('cushion').classList.toggle('off', catImageHasCushion());
    placeAccLayer();
  }

  // Xử lý ảnh: thu nhỏ, xoá nền đơn sắc (loang từ mép ảnh), cắt lề trống
  async function processImage(url, opt) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, (opt.maxSize || 720) / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, w, h);
    const data = cx.getImageData(0, 0, w, h);
    if (opt.removeBackground) removeBackground(data.data, w, h, Number(opt.tolerance) || 34);
    cx.putImageData(data, 0, 0);
    let out = cv;
    const bb = opt.autoCrop ? contentBox(data.data, w, h) : null;
    if (bb) {
      out = document.createElement('canvas');
      out.width = bb.w;
      out.height = bb.h;
      out.getContext('2d').drawImage(cv, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    }
    const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
    return { src: URL.createObjectURL(blob), aspect: out.width / out.height };
  }

  // Loang từ viền ảnh: điểm ảnh giống màu nền (so với điểm bên cạnh và với màu nền trung bình) -> trong suốt
  function removeBackground(d, w, h, tol) {
    const n = w * h;
    const border = [];
    for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
    // Ảnh đã có nền trong suốt -> bỏ qua
    let clear = 0;
    for (const p of border) if (d[p * 4 + 3] < 200) clear++;
    if (clear > border.length * 0.5) return;
    let R = 0, G = 0, B = 0;
    for (const p of border) { R += d[p * 4]; G += d[p * 4 + 1]; B += d[p * 4 + 2]; }
    R /= border.length; G /= border.length; B /= border.length;
    const stepTol = (tol * 0.5) ** 2;
    const globalTol = (tol * 2.2) ** 2;
    const toBg = (i) => (d[i] - R) ** 2 + (d[i + 1] - G) ** 2 + (d[i + 2] - B) ** 2;
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    let qh = 0, qt = 0;
    for (const p of border) if (!seen[p] && toBg(p * 4) <= globalTol) { seen[p] = 1; queue[qt++] = p; }
    while (qh < qt) {
      const p = queue[qh++];
      const i = p * 4;
      const x = p % w;
      const near = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
      for (const q of near) {
        if (q < 0 || seen[q]) continue;
        const j = q * 4;
        const step = (d[j] - d[i]) ** 2 + (d[j + 1] - d[i + 1]) ** 2 + (d[j + 2] - d[i + 2]) ** 2;
        if (step <= stepTol && toBg(j) <= globalTol) { seen[q] = 1; queue[qt++] = q; }
      }
      d[i + 3] = 0;
    }
    // Làm mềm viền: điểm sát vùng đã xoá mà vẫn gần màu nền -> bán trong suốt (bớt viền kem)
    const edgeTol = (tol * 3) ** 2;
    for (let p = 0; p < n; p++) {
      const i = p * 4;
      if (seen[p] || toBg(i) > edgeTol) continue;
      const x = p % w;
      if ((x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1]) || (p >= w && seen[p - w]) || (p < n - w && seen[p + w])) d[i + 3] = 120;
    }
  }

  // Khung chứa phần không trong suốt (để cắt lề)
  function contentBox(d, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // Hỏi server danh sách ảnh thật, xử lý từng ảnh; ảnh lỗi thì dùng SVG
  async function loadAssets() {
    try {
      if (params.get('images') === '0') throw new Error('skip'); // ?images=0: ép dùng nhân vật SVG
      const { files = [] } = await (await fetch('/api/game/assets')).json();
      const opt = cfg.overlay.imageProcessing || {};
      const wanted = new Set();
      const a = cfg.overlay.assets || {};
      for (const group of [a.cat, a.dog]) Object.values(group || {}).forEach((f) => wanted.add(f));
      wanted.add(a.plate);
      wanted.add(a.cushion);
      for (const f of files) {
        if (!wanted.has(f) || images.has(f)) continue;
        const url = '/game/assets/' + encodeURIComponent(f);
        const o = { ...opt, ...(opt.perFile?.[f] || {}) }; // cho phép chỉnh riêng từng ảnh
        try {
          images.set(f, o.removeBackground || o.autoCrop ? await processImage(url, o) : await rawImage(url));
        } catch (e) {
          console.warn('Không xử lý được ảnh', f, e);
        }
      }
    } catch {}
    stage.classList.remove('loading');
    if (state) render(state);
  }
  async function rawImage(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: url, aspect: img.naturalWidth / img.naturalHeight };
  }
  setTimeout(() => stage.classList.remove('loading'), 6000); // dự phòng: không bao giờ ẩn cảnh quá 6 giây

  // ---- Vị trí nhân vật (đọc từ config overlay.layout) ----
  const ORBIT = { cx: 360, cy: 880, a: 255, b: 170, period: 2600 };
  const pos = { dog: { x: 0, y: 0, s: 1 }, cat: { x: 0, y: 0, s: 1 }, mouse: { x: 360, y: 880, s: 1 } };
  const el = { dog: $('dogPos'), cat: $('catPos'), mouse: $('chaseMouse') };
  function sizeOf(name) {
    if (name === 'mouse') return [60, 50];
    const l = cfg.overlay.layout[name];
    return [l.width, l.height];
  }

  // Mèo nằm trên đệm: ảnh có sẵn đệm thì chân = đáy đệm, còn lại ngồi trên mặt đệm
  function catHome() {
    const L = cfg.overlay.layout;
    const y = catImageHasCushion() ? L.cat.y : L.cushion.y - L.cushion.height * 0.42;
    return { x: L.cat.x, y, s: 1 };
  }

  // Đặt đệm, đĩa cá và kích thước khung nhân vật theo config
  function layoutScene() {
    const L = cfg.overlay.layout;
    const box = (node, l) => Object.assign(node.style, { left: l.x - l.width / 2 + 'px', top: l.y - l.height + 'px', width: l.width + 'px', height: l.height + 'px' });
    box($('cushion'), L.cushion);
    box($('plate'), L.plate);
    Object.assign($('spillFish').style, { left: L.plate.x + L.plate.width * 0.45 + 'px', top: L.plate.y - 40 + 'px' });
    for (const name of ['dog', 'cat']) {
      el[name].style.width = L[name].width + 'px';
      el[name].style.height = L[name].height + 'px';
    }
    placeAccLayer();
  }

  // Lớp phụ kiện khớp đúng khung hình đang hiển thị của chó (ảnh co vừa, chân chạm đáy)
  function placeAccLayer() {
    if (!cfg) return;
    const r = contentRect('dog', dogAspect);
    Object.assign($('accLayer').style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }

  // Khung hình thực tế trong khung nhân vật (co vừa, căn giữa, chân chạm đáy)
  function contentRect(name, aspect) {
    const [W0, H0] = sizeOf(name);
    let width = W0, height = W0 / aspect;
    if (height > H0) { height = H0; width = H0 * aspect; }
    return { left: (W0 - width) / 2, top: H0 - height, width, height };
  }

  function dogStepPos(step) {
    const p = cfg.overlay.dogPath;
    const max = state?.maxStep || 5;
    const t = clamp(step / max, 0, 1);
    return { x: lerp(p.from.x, p.to.x, t), y: lerp(p.from.y, p.to.y, t), s: lerp(p.from.scale, p.to.scale, t) };
  }

  // Đặt nhân vật theo điểm chân (giữa đáy khung)
  function place(name, p) {
    const [w, h] = sizeOf(name);
    pos[name] = p;
    el[name].style.transform = `translate(${(p.x - w / 2).toFixed(1)}px, ${(p.y - h).toFixed(1)}px) scale(${p.s.toFixed(3)})`;
  }

  // Chạy vòng quanh màn hình (quỹ đạo oval) bằng requestAnimationFrame
  const orbits = {}; // name -> { start, from, lag }
  let orbitT0 = 0;
  let rafOn = false;
  function setOrbit(name, on, lag = 0) {
    if (on && !orbits[name]) {
      if (!Object.keys(orbits).length) orbitT0 = performance.now();
      orbits[name] = { start: performance.now(), from: { ...pos[name] }, lag };
      el[name].classList.remove('glide');
      if (!rafOn) { rafOn = true; requestAnimationFrame(frame); }
    } else if (!on && orbits[name]) {
      delete orbits[name];
      el[name].classList.add('glide');
      el[name].querySelector('.face')?.classList.remove('flip');
    }
  }
  function frame(t) {
    const names = Object.keys(orbits);
    if (!names.length) { rafOn = false; return; }
    const theta = Math.PI + (2 * Math.PI * (t - orbitT0)) / ORBIT.period;
    for (const name of names) {
      const o = orbits[name];
      const th = theta - o.lag;
      const target = { x: ORBIT.cx + ORBIT.a * Math.cos(th), y: ORBIT.cy + ORBIT.b * Math.sin(th), s: 0.95 };
      const k = clamp((t - o.start) / 600, 0, 1); // trượt mượt từ chỗ đứng vào quỹ đạo
      const e = k * (2 - k);
      place(name, { x: lerp(o.from.x, target.x, e), y: lerp(o.from.y, target.y, e), s: lerp(o.from.s, target.s, e) });
      // Lật hình theo hướng chạy (hướng mặt gốc: SVG chó phải / mèo trái; ảnh thật theo config imageFacing)
      const movingLeft = Math.sin(th) > 0;
      const face = el[name].querySelector('.face');
      if (face) {
        const pose = name === 'dog' ? state.dogState : state.catState;
        const facing = usingImage(name, pose) ? cfg.overlay.imageFacing?.[name] || 'right' : name === 'dog' ? 'right' : 'left';
        face.classList.toggle('flip', facing === 'right' ? movingLeft : !movingLeft);
      }
    }
    requestAnimationFrame(frame);
  }

  function updateMotion() {
    const dogRun = state.dogState === 'running';
    const catChase = state.catState === 'chasing';
    const mouseChase = catChase && !dogRun; // mèo đuổi chuột (sự kiện chuột)
    setOrbit('dog', dogRun, 0);
    setOrbit('cat', catChase, dogRun ? 0.95 : 0);
    setOrbit('mouse', mouseChase, -0.75);
    el.mouse.classList.toggle('hidden', !mouseChase);
    if (!dogRun) place('dog', dogStepPos(state.dogStep));
    if (!catChase) place('cat', catHome());
  }

  // ---- Dấu chân thể hiện bước của chó ----
  function buildPaws() {
    const box = $('paws');
    const max = state?.maxStep || 5;
    let html = '';
    for (let i = 0; i < max; i++) {
      const p = dogStepPos(i);
      html += `<div class="paw" style="left:${p.x}px;top:${p.y + 14}px">🐾</div>`;
    }
    box.innerHTML = html;
    box.dataset.max = max;
  }

  // ---- Áp dụng config ----
  function applyConfig(c) {
    cfg = c;
    const o = c.overlay;
    const bg = params.get('bg') || o.background;
    stage.classList.toggle('bg-kitchen', bg === 'kitchen');
    stage.classList.toggle('bg-transparent', bg !== 'kitchen');
    $('mq1').textContent = o.marquee;
    $('mq2').textContent = o.marquee;
    document.querySelector('#marquee .track').style.setProperty('--mq', (o.marqueeSeconds || 22) + 's');
    layoutScene();
    if (state) { buildPaws(); render(state); }
  }

  // ---- Vẽ theo state ----
  const CAT_MOOD = { sleeping: '💤', oneEye: '👁️', awake: '❗', angry: '💢', chasing: '💨', eating: '😋' };
  const DOG_MOOD = { sitting: '', sneaking: '🤫', frozen: '😱', eating: '😋', running: '💨', begging: '🥺<small>Xin lỗi Boss!</small>' };
  const EVENT_ICON = { mouse: '🐭', doorbell: '🔔', spill: '🍽️' };
  const MEDALS = ['🥇', '🥈', '🥉', '4.', '5.', '6.', '7.', '8.', '9.', '10.'];

  function render(s) {
    if (!cfg) return;
    if (Number($('paws').dataset.max) !== s.maxStep) buildPaws();

    // Thanh đo
    $('catFill').style.width = s.catFullness + '%';
    $('dogFill').style.width = s.dogHunger + '%';
    $('catVal').textContent = s.catFullness;
    $('dogVal').textContent = s.dogHunger;
    $('catMeter').classList.toggle('warn', s.catFullness <= 15);
    $('dogMeter').classList.toggle('warn', s.dogHunger >= 90);

    // Mục tiêu xu
    $('goalText').textContent = `Mục tiêu: ${fmt(s.sessionCoins)} / ${fmt(s.goalCoins)} xu — ${cfg.overlay.goalText}`;
    $('goalFill').style.width = clamp((s.sessionCoins / Math.max(1, s.goalCoins)) * 100, 0, 100) + '%';
    $('fishCount').textContent = fmt(s.fishStolenCount);
    $('dogLevel').textContent = s.dogLevel;
    $('dogTag').textContent = `CHÓ NGỐ · CẤP ${s.dogLevel}`;

    // Bảng vinh danh
    $('giftList').innerHTML = s.topGifters.length
      ? s.topGifters.map((g, i) => `<li><span>${MEDALS[i]}</span><span class="n">${esc(g.user)}</span><span class="v">${fmt(g.coins)} xu</span></li>`).join('')
      : '<li class="empty">Chưa có quà nào</li>';
    $('cmdList').innerHTML = s.topCommanders.length
      ? s.topCommanders.map((g, i) => `<li><span>${MEDALS[i]}</span><span class="n">${esc(g.user)}</span><span class="v">${fmt(g.count)}</span></li>`).join('')
      : '<li class="empty">Bình luận "cho chó ăn"!</li>';

    // Nhân vật
    $('catBody').dataset.pose = s.catState;
    $('dogBody').dataset.pose = s.dogState;
    const spill = s.currentEvent?.type === 'spill';
    const catMood = $('catMood');
    catMood.className = 'mood' + (s.catState === 'sleeping' && !spill ? ' float' : '');
    catMood.innerHTML = spill ? '❓' : s.catHungry && s.catState === 'awake' ? '🍽️<small>Đói quá! "mèo ăn"</small>' : CAT_MOOD[s.catState] || '';
    $('dogMood').innerHTML = spill ? '❓' : s.dogState === 'sitting' && s.dogHunger >= 100 ? '🤤' : DOG_MOOD[s.dogState] || '';
    renderAccessories(s);
    updateMotion();

    // Dấu chân
    document.querySelectorAll('#paws .paw').forEach((p, i) => p.classList.toggle('on', s.dogState !== 'running' && i <= s.dogStep));

    // Đĩa cá
    const plate = $('plate');
    plate.dataset.state = s.plate;
    if (prev.plate && prev.plate !== 'full' && s.plate === 'full') {
      plate.classList.remove('refill');
      void plate.offsetWidth;
      plate.classList.add('refill');
    }
    $('spillFish').classList.toggle('on', s.plate === 'spilled');
    $('mouse').classList.toggle('hidden', s.currentEvent?.type !== 'mouse');

    renderBanner(s);
    refreshImages();
    prev = { plate: s.plate, dogLevel: s.dogLevel };
  }

  // Phụ kiện theo cấp (cộng dồn): nơ đỏ, cà vạt, kính râm...
  let accKey = '';
  function renderAccessories(s) {
    const list = s.accessories || [];
    const img = usingImage('dog', s.dogState); // ảnh thật dùng toạ độ riêng (a.image) nếu có
    const key = list.map((a) => a.level + a.emoji).join('|');
    if (key + img === accKey) return;
    const isNew = accKey !== '' && !accKey.startsWith(key);
    accKey = key + img;
    $('accLayer').innerHTML = list
      .map((a) => {
        const p = img && a.image ? { ...a, ...a.image } : a;
        return `<span class="acc${isNew && a.level === s.dogLevel ? ' new' : ''}" title="${esc(a.name)}" style="left:${p.x}%;top:${p.y}%;font-size:${p.size}px">${esc(a.emoji)}</span>`;
      })
      .join('');
  }

  // Banner sự kiện + đếm ngược
  function renderBanner(s) {
    const ev = s.currentEvent;
    const b = $('banner');
    if (!ev) { b.classList.add('hidden'); b.dataset.key = ''; return; }
    const key = ev.type + ev.startedAt;
    if (b.dataset.key !== key) {
      b.dataset.key = key;
      b.classList.remove('hidden');
      b.style.animation = 'none';
      void b.offsetWidth;
      b.style.animation = '';
    }
    $('bannerTitle').textContent = `${EVENT_ICON[ev.type] || '⚡'} ${ev.label}`;
    $('bannerHint').textContent = ev.hint || '';
    tickBanner();
  }
  function tickBanner() {
    const ev = state?.currentEvent;
    if (!ev) return;
    const left = Math.max(0, Math.ceil((ev.endsAt - (Date.now() + clockOffset)) / 1000));
    let html = `<span class="cd">⏱ ${left}s</span>`;
    if (ev.progress) html += `<span class="cd">🙋 ${ev.progress.count}/${ev.progress.required} người</span>`;
    $('bannerRow').innerHTML = html;
  }
  setInterval(tickBanner, 250);

  // ---- Bong bóng lệnh: tối đa N cái, bay lên rồi mờ dần ----
  function addBubble(e) {
    const box = $('bubbles');
    const ms = cfg?.overlay.bubbleMs || 3200;
    const div = document.createElement('div');
    div.className = 'bubble' + (e.command && e.command !== 'feedDog' ? ' cat' : '');
    div.style.setProperty('--dur', ms / 1000 + 's');
    div.innerHTML = `<b>@${esc(e.user)}</b>: ${esc(e.text)}`;
    box.appendChild(div);
    const max = cfg?.overlay.maxBubbles || 3;
    while (box.children.length > max) box.firstElementChild.remove();
    [...box.children].reverse().forEach((c, i) => { c.style.bottom = i * 50 + 'px'; });
    setTimeout(() => div.remove(), ms);
  }

  // ---- Thông báo nhỏ ----
  function toast(html, kind = '') {
    const box = $('toasts');
    const ms = cfg?.overlay.toastMs || 3500;
    const div = document.createElement('div');
    div.className = 'toast stroke ' + kind;
    div.style.setProperty('--hide', (ms - 500) / 1000 + 's');
    div.innerHTML = html;
    box.appendChild(div);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => div.remove(), ms);
  }

  // ---- Tên người tặng to giữa màn hình (xếp hàng lần lượt) ----
  const spotQueue = [];
  let spotBusy = false;
  function spotlight(item) {
    spotQueue.push(item);
    if (!spotBusy) nextSpot();
  }
  function nextSpot() {
    const it = spotQueue.shift();
    const box = $('spotlight');
    if (!it) { spotBusy = false; box.innerHTML = ''; return; }
    spotBusy = true;
    const ms = it.ms || 4000;
    box.innerHTML = `<div class="spot stroke ${it.cls || ''}" style="--hide:${(ms - 500) / 1000}s"><div class="k">${it.k}</div><div class="big">${it.big}</div><div class="s">${it.s || ''}</div></div>`;
    if (it.confetti) confetti(it.confetti);
    setTimeout(nextSpot, ms);
  }

  // ---- Pháo giấy bằng canvas (tự viết, không cần thư viện) ----
  const cv = $('confetti');
  const ctx = cv.getContext('2d');
  const COLORS = ['#fe2c55', '#25f4ee', '#ffd166', '#3ddc84', '#ff8c42', '#b673d9', '#ffffff'];
  let parts = [];
  let confettiOn = false;
  function confetti(n = 160) {
    for (let i = 0; i < n && parts.length < 600; i++) {
      parts.push({
        x: Math.random() * W, y: -20 - Math.random() * 500,
        vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4,
        w: 8 + Math.random() * 8, h: 10 + Math.random() * 10,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3,
        c: COLORS[(Math.random() * COLORS.length) | 0],
      });
    }
    if (!confettiOn) { confettiOn = true; requestAnimationFrame(drawConfetti); }
  }
  function drawConfetti() {
    ctx.clearRect(0, 0, W, H);
    parts = parts.filter((p) => p.y < H + 40);
    for (const p of parts) {
      p.vy += 0.06; p.vx *= 0.995; p.x += p.vx + Math.sin(p.rot) * 0.8; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(Math.cos(p.rot * 1.7), 1);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (parts.length) requestAnimationFrame(drawConfetti);
    else { confettiOn = false; ctx.clearRect(0, 0, W, H); }
  }

  // ---- Xử lý hiệu ứng 1 lần từ server (kèm hiệu ứng âm thanh + giọng đọc) ----
  function onFx(e) {
    const name = `<b>${esc(e.name)}</b>`;
    switch (e.type) {
      case 'bubble': addBubble(e); break;
      case 'smallGift': toast(`🐟 ${name} ném cá cho Chó Ngố!`, 'good'); audio.play('coinSmall'); break;
      case 'mediumGift':
        toast(`🏃 ${name} tặng ${esc(e.giftName)}: Chó Ngố cuỗm cả con cá!`, 'good');
        audio.play('chase');
        audio.say('mediumGift', { username: e.name });
        break;
      case 'largeGift':
        spotlight({ k: '👑 BOSS NỔI GIẬN! 👑', big: esc(e.name), s: `đã tặng ${esc(e.giftName)} x${e.count} (${fmt(e.coins)} xu)`, ms: e.ms, confetti: 260 });
        audio.play('fanfare');
        audio.say('largeGift', { username: e.name });
        break;
      case 'goal':
        spotlight({ cls: 'goal', k: '🎉 ĐẠT MỤC TIÊU! 🎉', big: `${fmt(e.goal)} xu`, s: `Chó Ngố được ăn no một bữa • Mục tiêu mới: ${fmt(e.next)} xu`, ms: e.ms, confetti: 450 });
        audio.play('levelup');
        audio.say('goal');
        break;
      case 'levelUp': {
        const acc = (e.accessories || []).map((a) => `${esc(a.emoji)} ${esc(a.name)}`).join(', ');
        spotlight({ cls: 'level', k: '⭐ LÊN CẤP! ⭐', big: `Chó Ngố cấp ${e.level}`, s: acc ? `Phần thưởng: ${acc}` : 'Càng trộm càng giỏi!', ms: e.ms, confetti: 140 });
        audio.play('levelup');
        audio.say('levelUp', { level: e.level });
        break;
      }
      case 'steal': toast('😋 Chó Ngố trộm cá thành công!', 'good'); break;
      case 'caught': toast('🚨 Mèo Boss bắt quả tang Chó Ngố!', 'bad'); break;
      case 'blocked': toast('🛑 Mèo Boss đang canh! Chó Ngố đứng hình', 'bad'); break;
      case 'catHungry': toast('😾 Mèo Boss đói rồi! Bình luận "mèo ăn"', 'bad'); break;
      case 'mouseResult': toast(e.success ? '🐭 Mèo Boss bắt được chuột! +no' : '🐭 Chuột chạy mất rồi!', e.success ? 'good' : 'bad'); break;
      case 'event':
        audio.play('event');
        if (e.eventType === 'mouse') audio.say('mouse');
        break;
    }
  }

  // Hiệu ứng âm thanh theo thay đổi tư thế (so state cũ với state mới)
  function soundsFromState(a, b) {
    const watching = (c) => c === 'oneEye' || c === 'awake';
    if (b.dogStep > a.dogStep && b.dogState !== 'running') audio.play('dogStep');
    if (watching(b.catState) && !watching(a.catState)) audio.play('catMeow');
    if (b.dogState === 'frozen' && a.dogState !== 'frozen') audio.play('dogWhimper');
    if (b.dogState === 'eating' && a.dogState !== 'eating') audio.play('eat');
  }

  // Chữ thay giọng đọc (khi máy không có giọng tiếng Việt)
  function showCaption(text) {
    const c = $('caption');
    if (!text) { c.classList.add('hidden'); return; }
    c.textContent = '📢 ' + text;
    c.classList.remove('hidden');
    c.style.animation = 'none';
    void c.offsetWidth;
    c.style.animation = '';
  }

  // ---- Kết nối realtime ----
  const socket = io('/game');

  // Âm thanh: OBS thường tự phát được; trình duyệt thường cần 1 lần bấm (nút 🔊 hoặc bấm vào trang)
  const AUDIO_KIND = PREVIEW && window.parent !== window ? 'preview' : window.obsstudio ? 'obs' : 'browser';
  let audioStatus = null;
  const audio = window.createGameAudio({
    kind: AUDIO_KIND,
    hardMute: params.get('sound') === '0',
    localMute: params.get('listen') === '0',
    onStatus(st) {
      audioStatus = st;
      $('audioUnlock').classList.toggle('hidden', !st.blocked);
      if (socket.connected) socket.emit('overlay:status', st);
    },
    onCaption: showCaption,
  });
  $('audioUnlock').addEventListener('click', (e) => { e.stopPropagation(); audio.unlock(); });
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => audio.blocked && audio.unlock());
  // Khung xem trước trên dashboard: nút "Bật âm thanh" gửi postMessage sang đây
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'game-audio') return;
    audio.setLocalMute(!e.data.listen);
    if (e.data.listen) audio.unlock();
  });
  socket.on('audioCmd', (c) => {
    if (c.action === 'unlock') audio.unlock();
    else if (c.action === 'testVoice') audio.say('test');
    else if (c.action === 'reload') audio.refreshFiles(true);
  });

  socket.on('config', (c) => {
    const first = !cfg;
    applyConfig(c);
    audio.setConfig(c.audio);
    if (first) { loadAssets(); audio.refreshFiles(); }
  });
  socket.on('state', (s) => {
    clockOffset = s.serverNow - Date.now();
    const first = !state;
    if (state) soundsFromState(state, s);
    state = s;
    if (first && cfg) {
      // Lần đầu: đặt nhân vật vào chỗ ngay, không trượt từ góc màn hình
      buildPaws();
      el.dog.classList.remove('glide');
      el.cat.classList.remove('glide');
      render(s);
      void stage.offsetWidth;
      el.dog.classList.add('glide');
      el.cat.classList.add('glide');
      return;
    }
    render(s);
  });
  socket.on('fx', onFx);
  socket.on('connect', () => {
    if (cfg) loadAssets();
    if (audioStatus) socket.emit('overlay:status', audioStatus); // server khởi động lại -> báo lại trạng thái âm thanh
  });

  // Cho phép chụp/kiểm thử: window.__game
  window.__game = { get state() { return state; }, confetti, toast, processImage, audio };
})();
