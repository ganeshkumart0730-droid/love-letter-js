const LOVE_PHRASES = window.LOVE_PHRASES || [];

// =========================================================================
// Configuration & 22-Second Reference Timeline
// =========================================================================
const PORTRAIT_W = 2160;
const PORTRAIT_H = 2160 * 1.18; // Tall viewport aspect matching ~60.5% of 9:16
const MAX_ZOOM = 40;

const T_HOLD_START = 1.0;
const T_ZOOM_OUT_DUR = 6.0;
const T_ZOOM_OUT_END = T_HOLD_START + T_ZOOM_OUT_DUR; // 7.0s
const T_CURSOR_START = 7.4;
const T_CURSOR_END = 15.2;
const T_PORTRAIT_HOLD_END = 17.6;
const T_LOOP_END = 21.8;

const CODE_LINES = [
  '// i wrote "I love you" 7,000 times... 🤍',
  "const words = loveIn(52) // languages",
  "camera.zoomOut(from: 'I love you')",
  "words.become(myPhoto).blackAndWhite()",
  "cursor.visit(eye, lips, hair)",
  "spot.colour().shine().float()",
  "camera.zoomIn('I love you') // loop",
];

const FONT_STACK =
  '"Noto Sans", "Noto Sans Devanagari", "Noto Sans Kannada", "Noto Sans Telugu", "Noto Sans Tamil", "Noto Sans Bengali", "Noto Sans Malayalam", "Noto Sans Gujarati", "Noto Sans Gurmukhi", "Noto Sans Arabic", "Noto Sans Hebrew", "Noto Sans KR", "Noto Sans JP", "Noto Sans SC", "Noto Sans TC", "Noto Sans Thai", "Noto Sans Sinhala", sans-serif';

const PASTEL_COLORS = [
  "#ff9ed2", // Soft pink
  "#ffe896", // Butter yellow
  "#ffb7dc", // Rose blush
  "#fff0b8", // Warm cream gold
];

const CURSOR_GLOW_PALETTE = [
  [255, 118, 182], // Rose pink
  [255, 224, 130], // Butter gold
  [145, 220, 255], // Soft cyan
  [210, 155, 255], // Soft lavender
];

// =========================================================================
// DOM References
// =========================================================================
const stage = document.getElementById("stage");
const viewportZone = document.getElementById("viewportZone");
const canvas = document.getElementById("portraitCanvas");
const ctx = canvas.getContext("2d");

const hudWords = document.getElementById("hudWords");
const hudClock = document.getElementById("hudClock");
const hudPhase = document.getElementById("hudPhase");
const hudZoom = document.getElementById("hudZoom");
const topCaption = document.getElementById("topCaption");
const phaseFill = document.getElementById("phaseFill");
const footerStatus = document.getElementById("footerStatus");
const editorBody = document.getElementById("editorBody");

const wordTooltip = document.getElementById("wordTooltip");
const tooltipLang = document.getElementById("tooltipLang");
const tooltipPhrase = document.getElementById("tooltipPhrase");
const demoCursor = document.getElementById("demoCursor");

const uploadOverlay = document.getElementById("uploadOverlay");
const dropZone = document.getElementById("dropZone");
const photoInput = document.getElementById("photoInput");
const demoBtn = document.getElementById("demoBtn");
const loadingOverlay = document.getElementById("loadingOverlay");

const saveBtn = document.getElementById("saveBtn");
const videoBtn = document.getElementById("videoBtn");
const invertBtn = document.getElementById("invertBtn");
const replayBtn = document.getElementById("replayBtn");
const cleanBtn = document.getElementById("cleanBtn");

// =========================================================================
// State
// =========================================================================
let portraitCanvas = null; // Offscreen B&W pixel-accurate word portrait
let wordItems = [];        // Exact array of placed words for 40x vector crispness & hover tooltip lookup!
let rowBuckets = [];       // Fast row-indexed lookup for hovered words
let lineHeightGlobal = 13;
let centerHeroWord = null; // Reference to the exact center "I love you"
let currentImage = null;
let invertBrightness = false;
let isPlaying = false;
let loopStartTime = 0;
let rafId = null;
let lastCaption = "";
let lastEditorState = "";

// Real-time interactive pointer
const pointer = {
  active: false,
  nx: 0.5,
  ny: 0.5,
  smoothX: 0.5,
  smoothY: 0.5,
  lastMove: 0,
};

// =========================================================================
// Helpers
// =========================================================================
const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const lerp = (a, b, t) => a + (b - a) * t;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function expLerp(fromScale, toScale, t) {
  return Math.exp(lerp(Math.log(fromScale), Math.log(toScale), t));
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightLine(line) {
  if (line.trimStart().startsWith("//")) {
    return `<span class="tok-comment">${escapeHtml(line)}</span>`;
  }
  let out = escapeHtml(line);
  out = out.replace(/(&#39;[^&]*&#39;|'[^']*'?|"[^"]*"?)/g, '<span class="tok-str">$1</span>');
  out = out.replace(/\b(const|let|var|from)\b/g, '<span class="tok-kw">$1</span>');
  out = out.replace(/\b(loveIn|zoomOut|become|blackAndWhite|visit|colour|shine|float|zoomIn)\b/g, '<span class="tok-fn">$1</span>');
  out = out.replace(/\b(\d+)\b/g, '<span class="tok-num">$1</span>');
  return out;
}

// =========================================================================
// Enhanced B&W Photo Buffer
// =========================================================================
function buildEnhancedGrayscaleCanvas(sourceImg, width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d", { willReadFrequently: true });

  const srcW = sourceImg.naturalWidth || sourceImg.width;
  const srcH = sourceImg.naturalHeight || sourceImg.height;
  const srcAspect = srcW / srcH;
  const dstAspect = width / height;

  let drawW, drawH, offsetX, offsetY;
  if (srcAspect > dstAspect) {
    drawH = height;
    drawW = height * srcAspect;
    offsetX = (width - drawW) / 2;
    offsetY = 0;
  } else {
    drawW = width;
    drawH = width / srcAspect;
    offsetX = 0;
    offsetY = (height - drawH) * 0.2;
  }

  g.fillStyle = "#000";
  g.fillRect(0, 0, width, height);
  g.drawImage(sourceImg, offsetX, offsetY, drawW, drawH);

  const imgData = g.getImageData(0, 0, width, height);
  const d = imgData.data;
  const total = width * height;
  const lum = new Float32Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const y = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    lum[i] = y;
    hist[clamp(y | 0, 0, 255)]++;
  }

  let acc = 0, pLow = 0, pHigh = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= total * 0.02) { pLow = i; break; }
  }
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc >= total * 0.02) { pHigh = i; break; }
  }

  const span = Math.max(20, pHigh - pLow);
  for (let i = 0; i < total; i++) {
    let v = clamp((lum[i] - pLow) / span, 0, 1);
    v = Math.pow(v, 0.78);
    v = v * v * (3 - 2 * v);
    if (invertBrightness) v = 1 - v;
    const shade = v < 0.06 ? 0 : Math.round(lerp(0, 255, (v - 0.06) / 0.94));
    d[i * 4] = shade;
    d[i * 4 + 1] = shade;
    d[i * 4 + 2] = shade;
    d[i * 4 + 3] = 255;
  }

  g.putImageData(imgData, 0, 0);
  return c;
}

// =========================================================================
// Build ~7,000-Word Monochrome Portrait + Exact Hover Lookup Index
// =========================================================================
function generateWordPortrait(sourceImg) {
  const mask = document.createElement("canvas");
  mask.width = PORTRAIT_W;
  mask.height = PORTRAIT_H;
  const mCtx = mask.getContext("2d");

  mCtx.fillStyle = "#000000";
  mCtx.fillRect(0, 0, PORTRAIT_W, PORTRAIT_H);

  // Tuned to fit ~7,000 crisp words across our 2160 x 2549 viewport
  const fontSize = 11.4;
  const lineHeight = 13.4;
  const spaceWidth = 3.8;
  lineHeightGlobal = lineHeight;

  mCtx.font = `700 ${fontSize}px ${FONT_STACK}`;
  mCtx.textBaseline = "middle";
  mCtx.textAlign = "left";
  mCtx.fillStyle = "#ffffff";

  const measured = LOVE_PHRASES.map((p) => ({
    text: p.text,
    lang: p.lang,
    width: Math.max(15, mCtx.measureText(p.text).width),
  }));

  const deck = measured.map((_, i) => i);
  const shuffleDeck = () => {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
  };
  shuffleDeck();
  let phraseCursor = 0;

  const nextPhrase = () => {
    const idx = deck[phraseCursor++];
    if (phraseCursor >= deck.length) {
      phraseCursor = 0;
      shuffleDeck();
    }
    return measured[idx];
  };

  wordItems = [];
  rowBuckets = [];
  const rows = Math.floor(PORTRAIT_H / lineHeight);
  const centerRow = Math.floor(rows / 2);
  const centerX = PORTRAIT_W / 2;
  const centerY = centerRow * lineHeight + lineHeight / 2;
  const englishItem = measured[0]; // "I love you"

  centerHeroWord = {
    text: englishItem.text,
    lang: englishItem.lang,
    x: centerX - englishItem.width / 2,
    cx: centerX,
    y: centerY,
    w: englishItem.width,
    row: centerRow,
    color: "#ffe896",
  };

  for (let r = 0; r < rows; r++) {
    const y = r * lineHeight + lineHeight / 2;
    const bucket = [];
    let x = -(r % 3) * 16;

    while (x < PORTRAIT_W + 20) {
      // Reserve exact center slot for English "I love you"
      if (r === centerRow && x + 60 > centerHeroWord.x && x < centerHeroWord.x + centerHeroWord.w) {
        mCtx.fillText(centerHeroWord.text, centerHeroWord.x, centerHeroWord.y);
        wordItems.push(centerHeroWord);
        bucket.push(centerHeroWord);
        x = centerHeroWord.x + centerHeroWord.w + spaceWidth;
        continue;
      }

      const item = nextPhrase();
      const word = {
        text: item.text,
        lang: item.lang,
        x,
        cx: x + item.width / 2,
        y,
        w: item.width,
        row: r,
        color: PASTEL_COLORS[(r * 7 + bucket.length * 3) % PASTEL_COLORS.length],
      };

      mCtx.fillText(word.text, word.x, word.y);
      wordItems.push(word);
      bucket.push(word);
      x += item.width + spaceWidth;
    }
    rowBuckets.push(bucket);
  }

  // Pixel-accurate multiply against enhanced grayscale photo
  const gray = buildEnhancedGrayscaleCanvas(sourceImg, 720, Math.round(720 * (PORTRAIT_H / PORTRAIT_W)));
  const off = document.createElement("canvas");
  off.width = PORTRAIT_W;
  off.height = PORTRAIT_H;
  const oCtx = off.getContext("2d");

  oCtx.fillStyle = "#000000";
  oCtx.fillRect(0, 0, PORTRAIT_W, PORTRAIT_H);
  oCtx.drawImage(mask, 0, 0, PORTRAIT_W, PORTRAIT_H);

  oCtx.save();
  oCtx.globalCompositeOperation = "multiply";
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = "high";
  oCtx.drawImage(gray, 0, 0, PORTRAIT_W, PORTRAIT_H);
  oCtx.restore();

  hudWords.textContent = `words ${wordItems.length.toLocaleString()} · langs 52`;
  return off;
}

// Lookup exact word underneath a portrait-space coordinate (px, py)
function findWordAt(px, py) {
  const row = Math.floor(py / lineHeightGlobal);
  if (row < 0 || row >= rowBuckets.length) return null;
  const bucket = rowBuckets[row];
  for (let i = 0; i < bucket.length; i++) {
    const w = bucket[i];
    if (px >= w.x - 4 && px <= w.x + w.w + 4) return w;
  }
  // Fallback nearest in row
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < bucket.length; i++) {
    const dist = Math.abs(px - bucket[i].cx);
    if (dist < bestDist) {
      bestDist = dist;
      best = bucket[i];
    }
  }
  return best;
}

// =========================================================================
// Procedural Sample Portrait (for instant preview)
// =========================================================================
function createSamplePortrait() {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 1060;
  const g = c.getContext("2d");

  g.fillStyle = "#060608";
  g.fillRect(0, 0, c.width, c.height);

  const rim = g.createRadialGradient(540, 360, 40, 450, 500, 520);
  rim.addColorStop(0, "rgba(255,255,255,0.28)");
  rim.addColorStop(0.55, "rgba(180,180,180,0.08)");
  rim.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = rim;
  g.fillRect(0, 0, c.width, c.height);

  const hair = g.createRadialGradient(550, 340, 30, 450, 480, 390);
  hair.addColorStop(0, "#dfdfdf");
  hair.addColorStop(0.45, "#5c5c5c");
  hair.addColorStop(1, "#121212");
  g.fillStyle = hair;
  g.beginPath();
  g.ellipse(450, 510, 290, 370, -0.04, 0, Math.PI * 2);
  g.fill();

  const neck = g.createLinearGradient(340, 740, 560, 1060);
  neck.addColorStop(0, "#d4d4d4");
  neck.addColorStop(0.5, "#787878");
  neck.addColorStop(1, "#1a1a1a");
  g.fillStyle = neck;
  g.beginPath();
  g.moveTo(355, 720);
  g.quadraticCurveTo(450, 780, 545, 720);
  g.lineTo(620, 960);
  g.lineTo(840, 1060);
  g.lineTo(60, 1060);
  g.lineTo(280, 960);
  g.closePath();
  g.fill();

  const face = g.createRadialGradient(390, 520, 25, 450, 540, 250);
  face.addColorStop(0, "#ffffff");
  face.addColorStop(0.38, "#d8d8d8");
  face.addColorStop(0.75, "#747474");
  face.addColorStop(1, "#1e1e1e");
  g.fillStyle = face;
  g.beginPath();
  g.ellipse(450, 540, 185, 240, 0, 0, Math.PI * 2);
  g.fill();

  const eye = (cx, cy) => {
    const s = g.createRadialGradient(cx, cy, 4, cx, cy, 56);
    s.addColorStop(0, "rgba(22,22,22,0.75)");
    s.addColorStop(1, "rgba(22,22,22,0)");
    g.fillStyle = s;
    g.beginPath();
    g.ellipse(cx, cy, 54, 28, 0, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = "#f2f2f2";
    g.beginPath();
    g.ellipse(cx, cy + 5, 32, 13, 0, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = "#141414";
    g.beginPath();
    g.arc(cx, cy + 5, 12, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(cx - 4, cy + 1, 3.8, 0, Math.PI * 2);
    g.fill();
  };
  eye(374, 530);
  eye(526, 530);

  g.strokeStyle = "rgba(32,32,32,0.88)";
  g.lineWidth = 8;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(328, 496);
  g.quadraticCurveTo(372, 478, 416, 492);
  g.moveTo(484, 492);
  g.quadraticCurveTo(528, 478, 572, 496);
  g.stroke();

  const nose = g.createLinearGradient(444, 530, 456, 645);
  nose.addColorStop(0, "rgba(255,255,255,0.88)");
  nose.addColorStop(1, "rgba(255,255,255,0.12)");
  g.fillStyle = nose;
  g.beginPath();
  g.ellipse(447, 590, 11, 52, 0, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = "rgba(75,75,75,0.82)";
  g.beginPath();
  g.moveTo(400, 710);
  g.quadraticCurveTo(432, 690, 450, 699);
  g.quadraticCurveTo(468, 690, 500, 710);
  g.quadraticCurveTo(450, 752, 400, 710);
  g.fill();

  g.fillStyle = "rgba(248,248,248,0.78)";
  g.beginPath();
  g.ellipse(450, 722, 26, 6, 0, 0, Math.PI * 2);
  g.fill();

  return c;
}

// =========================================================================
// Render VS Code Editor Lines Dynamically
// =========================================================================
function updateEditor(elapsed) {
  const totalChars = CODE_LINES.reduce((sum, l) => sum + l.length, 0);
  const progress = clamp((elapsed - 0.2) / 16.5, 0, 1);
  let remaining = Math.floor(progress * totalChars);
  let activeRowIdx = 0;

  let html = "";
  for (let i = 0; i < CODE_LINES.length; i++) {
    const full = CODE_LINES[i];
    if (remaining <= 0 && i > 0) break;
    const sliceLen = Math.min(full.length, Math.max(0, remaining));
    const shown = full.slice(0, sliceLen);
    const isActive = remaining > 0 && remaining <= full.length;
    if (isActive || (remaining > full.length && i === CODE_LINES.length - 1)) {
      activeRowIdx = i;
    }
    remaining -= full.length;

    const caretHtml = (isActive || (i === CODE_LINES.length - 1 && progress >= 1))
      ? '<span class="caret"></span>'
      : "";

    html += `<div class="code-row${isActive ? " active" : ""}">` +
      `<span class="line-num">${i + 1}</span>` +
      `<span class="line-text">${highlightLine(shown)}${caretHtml}</span>` +
      `</div>`;
  }

  const key = `${html}`;
  if (key !== lastEditorState) {
    editorBody.innerHTML = html;
    lastEditorState = key;
  }
  return { progress, activeRowIdx };
}

// =========================================================================
// Razor-Sharp Pastel Vector Zoom Layer (40× → ~6×)
// =========================================================================
function drawCrispPastelCenterWords(ctx, w, h, camX, camY, zoom, pastelAlpha) {
  if (!centerHeroWord || pastelAlpha <= 0.01) return;

  const scaleToCanvas = (w / PORTRAIT_W) * zoom;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scaleToCanvas, scaleToCanvas);
  ctx.translate(-camX, -camY);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `700 11.4px ${FONT_STACK}`;

  // Only draw nearby rows around the camera center for blazing 60fps
  const halfRows = Math.ceil((h / (2 * scaleToCanvas)) / lineHeightGlobal) + 2;
  const centerR = Math.floor(camY / lineHeightGlobal);
  const rStart = Math.max(0, centerR - halfRows);
  const rEnd = Math.min(rowBuckets.length - 1, centerR + halfRows);

  const halfW = (w / (2 * scaleToCanvas)) + 140;

  for (let r = rStart; r <= rEnd; r++) {
    const bucket = rowBuckets[r];
    for (let i = 0; i < bucket.length; i++) {
      const word = bucket[i];
      if (word.x + word.w < camX - halfW || word.x > camX + halfW) continue;

      const isHero = word === centerHeroWord;
      ctx.globalAlpha = pastelAlpha;

      if (isHero) {
        // Signature glowing yellow + pink "I love you" right in the center
        const grad = ctx.createLinearGradient(word.x, word.y, word.x + word.w, word.y);
        grad.addColorStop(0, "#fff2a8");
        grad.addColorStop(0.55, "#ffe680");
        grad.addColorStop(1, "#ff8bc4");
        ctx.fillStyle = grad;
        ctx.shadowColor = "rgba(255, 165, 200, 0.85)";
        ctx.shadowBlur = 10;
        ctx.font = '700 11.8px "Cormorant Garamond", Georgia, serif';
      } else {
        ctx.fillStyle = word.color;
        ctx.shadowColor = "rgba(255, 210, 160, 0.32)";
        ctx.shadowBlur = 5;
        ctx.font = `700 11.4px ${FONT_STACK}`;
      }

      ctx.fillText(word.text, word.x, word.y);
    }
  }
  ctx.restore();
}

// =========================================================================
// Main Animation Frame
// =========================================================================
function setCaption(text, visible) {
  if (text !== lastCaption) {
    topCaption.textContent = text;
    lastCaption = text;
  }
  topCaption.classList.toggle("visible", visible);
}

function renderFrame(elapsed) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, h);

  if (!portraitCanvas || !centerHeroWord) return;

  // Determine camera zoom & target center (in PORTRAIT coordinates)
  let zoom = 1;
  let camX = PORTRAIT_W / 2;
  let camY = PORTRAIT_H / 2;
  let phaseLabel = "ZOOM · 1 sentence";
  let footerPhase = "zoom out";

  const nowMs = performance.now();
  const userActive = pointer.active && nowMs - pointer.lastMove < 2500;
  pointer.smoothX = lerp(pointer.smoothX, pointer.nx, 0.18);
  pointer.smoothY = lerp(pointer.smoothY, pointer.ny, 0.18);

  if (elapsed < T_HOLD_START) {
    zoom = MAX_ZOOM;
    camX = centerHeroWord.cx;
    camY = centerHeroWord.y;
    phaseLabel = "ZOOM · 1 sentence";
    footerPhase = "hero";
  } else if (elapsed < T_ZOOM_OUT_END) {
    const t = easeInOutCubic((elapsed - T_HOLD_START) / T_ZOOM_OUT_DUR);
    zoom = expLerp(MAX_ZOOM, 1, t);
    camX = lerp(centerHeroWord.cx, PORTRAIT_W / 2, t);
    camY = lerp(centerHeroWord.y, PORTRAIT_H / 2, t);
    phaseLabel = "ZOOM OUT · reveal";
    footerPhase = "zoom out";
  } else if (elapsed < T_CURSOR_END) {
    // Gentle close-up zoom while visiting words (eye, lips, hair)
    const inT = clamp((elapsed - T_ZOOM_OUT_END) / 1.1);
    const outT = clamp((T_CURSOR_END - elapsed) / 1.0);
    const env = Math.min(easeInOutCubic(inT), easeInOutCubic(outT));
    zoom = expLerp(1, 2.75, env);

    if (userActive) {
      camX = lerp(PORTRAIT_W / 2, pointer.smoothX * PORTRAIT_W, env * 0.45);
      camY = lerp(PORTRAIT_H / 2, pointer.smoothY * PORTRAIT_H, env * 0.45);
    } else {
      const ct = (elapsed - T_CURSOR_START) / (T_CURSOR_END - T_CURSOR_START);
      const pathX = 0.5 + Math.sin(ct * Math.PI * 2) * 0.14;
      const pathY = 0.48 + Math.sin(ct * Math.PI * 4) * 0.08 - 0.03;
      camX = lerp(PORTRAIT_W / 2, pathX * PORTRAIT_W, env * 0.72);
      camY = lerp(PORTRAIT_H / 2, pathY * PORTRAIT_H, env * 0.72);
    }
    phaseLabel = "CURSOR · colour · shine";
    footerPhase = "cursor";
  } else if (elapsed < T_PORTRAIT_HOLD_END) {
    zoom = 1;
    phaseLabel = "PORTRAIT · 52 langs";
    footerPhase = "portrait";
  } else {
    const t = easeInOutCubic(clamp((elapsed - T_PORTRAIT_HOLD_END) / (T_LOOP_END - T_PORTRAIT_HOLD_END)));
    zoom = expLerp(1, MAX_ZOOM, t);
    camX = lerp(PORTRAIT_W / 2, centerHeroWord.cx, t);
    camY = lerp(PORTRAIT_H / 2, centerHeroWord.y, t);
    phaseLabel = "ZOOM IN · loop";
    footerPhase = "zoom in";
  }

  // Draw offscreen monochrome portrait scaled smoothly from (camX, camY)
  const scaleToCanvas = (w / PORTRAIT_W) * zoom;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(w / 2, h / 2);
  ctx.scale(scaleToCanvas, scaleToCanvas);
  ctx.drawImage(portraitCanvas, -camX, -camY, PORTRAIT_W, PORTRAIT_H);
  ctx.restore();

  // Crossfade crisp pastel pink-yellow vector words when zoomed way in (> 4x)
  const pastelAlpha = clamp((Math.log(zoom) - Math.log(3.6)) / (Math.log(14) - Math.log(3.6)), 0, 1);
  if (pastelAlpha > 0.01) {
    // Darken monochrome portrait slightly behind pastel vector words at peak zoom
    ctx.fillStyle = `rgba(0, 0, 0, ${(pastelAlpha * 0.92).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    drawCrispPastelCenterWords(ctx, w, h, camX, camY, zoom, pastelAlpha);
  }

  // Live cursor word-glow + exact language tooltip pill!
  const showInteractive = userActive || (elapsed >= T_CURSOR_START && elapsed < T_CURSOR_END);
  if (showInteractive && zoom < 5.5) {
    const viewW = viewportZone.clientWidth;
    const viewH = viewportZone.clientHeight;
    let cursorScreenX, cursorScreenY;

    if (userActive) {
      cursorScreenX = pointer.smoothX * viewW;
      cursorScreenY = pointer.smoothY * viewH;
      demoCursor.style.opacity = "0";
    } else {
      const ct = clamp((elapsed - T_CURSOR_START) / (T_CURSOR_END - T_CURSOR_START));
      const dx = Math.sin(ct * Math.PI * 6) * viewW * 0.14;
      const dy = Math.cos(ct * Math.PI * 4) * viewH * 0.09;
      cursorScreenX = viewW * 0.5 + dx;
      cursorScreenY = viewH * 0.5 + dy;
      demoCursor.style.opacity = "1";
      demoCursor.style.transform = `translate(${cursorScreenX.toFixed(1)}px, ${cursorScreenY.toFixed(1)}px)`;
    }

    // Convert cursor screen position → exact PORTRAIT word coordinate
    const dprX = w / viewW;
    const dprY = h / viewH;
    const portraitX = camX + (cursorScreenX * dprX - w / 2) / scaleToCanvas;
    const portraitY = camY + (cursorScreenY * dprY - h / 2) / scaleToCanvas;

    const hoveredWord = findWordAt(portraitX, portraitY);

    // Subtle soft colour glow right around the cursor on canvas
    const cIdx = Math.floor((elapsed * 0.6) % CURSOR_GLOW_PALETTE.length);
    const rgb = CURSOR_GLOW_PALETTE[cIdx];
    const gx = cursorScreenX * dprX;
    const gy = cursorScreenY * dprY;
    const gr = w * 0.18;

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const glowGrad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    glowGrad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.55)`);
    glowGrad.addColorStop(0.5, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.2)`);
    glowGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (hoveredWord) {
      tooltipLang.textContent = hoveredWord.lang.toUpperCase();
      tooltipPhrase.textContent = hoveredWord.text;
      // Keep tooltip comfortably inside viewport edges
      const tx = Math.min(viewW - 180, cursorScreenX + 14);
      const ty = Math.min(viewH - 54, cursorScreenY + 14);
      wordTooltip.style.transform = `translate(${Math.max(8, tx).toFixed(1)}px, ${Math.max(8, ty).toFixed(1)}px)`;
      wordTooltip.classList.add("visible");
    }
  } else {
    wordTooltip.classList.remove("visible");
    demoCursor.style.opacity = "0";
  }

  // Poetic top serif narrative sequence
  if (elapsed < 3.6) {
    setCaption("every word, a different language...", elapsed > 0.15);
  } else if (elapsed < 7.2) {
    setCaption("...till the letter became you.", true);
  } else if (elapsed < 15.0) {
    setCaption("every glow is \u201CI love you\u201D in another language.", true);
  } else if (elapsed < 18.2) {
    setCaption("send this to the one you\u2019d write it for \u{1F90D}", true);
  } else {
    setCaption("", false);
  }

  // Update HUD readouts, progress bar, and VS Code typing card
  const pct = Math.round((elapsed / T_LOOP_END) * 100);
  hudClock.textContent = formatClock(elapsed);
  hudPhase.textContent = phaseLabel;
  hudZoom.textContent = `zoom ${zoom.toFixed(1)}\u00D7`;
  phaseFill.style.width = `${clamp((elapsed / T_LOOP_END) * 100, 0, 100).toFixed(2)}%`;
  footerStatus.textContent = `canvas \u00B7 ${footerPhase} \u00B7 ${pct}%`;

  updateEditor(elapsed);
}

function tick(now) {
  if (!isPlaying) return;
  const elapsed = ((now - loopStartTime) / 1000) % T_LOOP_END;
  renderFrame(elapsed);
  rafId = requestAnimationFrame(tick);
}

function restartLoop() {
  loopStartTime = performance.now();
  lastEditorState = "";
  if (!isPlaying) {
    isPlaying = true;
    rafId = requestAnimationFrame(tick);
  }
}

// =========================================================================
// Resize & Loading
// =========================================================================
function resizeCanvas() {
  const rect = viewportZone.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
}

async function loadAndRenderSource(sourceImg) {
  currentImage = sourceImg;
  loadingOverlay.classList.remove("hidden");
  uploadOverlay.classList.add("hidden");

  await new Promise((r) => setTimeout(r, 60));

  try {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    }
    portraitCanvas = generateWordPortrait(sourceImg);
    resizeCanvas();
    restartLoop();
  } finally {
    loadingOverlay.classList.add("hidden");
  }
}

function handleFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => loadAndRenderSource(img);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// =========================================================================
// Events
// =========================================================================
photoInput.addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) handleFile(file);
  photoInput.value = "";
});

demoBtn.addEventListener("click", () => {
  loadAndRenderSource(createSamplePortrait());
});

replayBtn.addEventListener("click", restartLoop);

// Export crisp 1080x1920 9:16 LOVE_LETTER.png poster
async function downloadPortraitPng() {
  if (!portraitCanvas) return;

  const prevLabel = saveBtn.textContent;
  saveBtn.textContent = "Saving…";
  saveBtn.disabled = true;

  try {
    const W = 1080;
    const H = 1920;
    const vpH = Math.round(H * 0.605); // 1162px portrait viewport
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const o = out.getContext("2d");

    // 1. Dark base
    o.fillStyle = "#050507";
    o.fillRect(0, 0, W, H);

    // 2. Top Zone: Full crisp B&W ~7,000-word portrait
    o.imageSmoothingEnabled = true;
    o.imageSmoothingQuality = "high";
    o.drawImage(portraitCanvas, 0, 0, PORTRAIT_W, PORTRAIT_H, 0, 0, W, vpH);

    // Subtle viewfinder corner brackets
    o.strokeStyle = "rgba(255,255,255,0.28)";
    o.lineWidth = 2;
    const m = 20, b = 24;
    o.beginPath();
    o.moveTo(m, m + b); o.lineTo(m, m); o.lineTo(m + b, m);
    o.moveTo(W - m - b, m); o.lineTo(W - m, m); o.lineTo(W - m, m + b);
    o.moveTo(m, vpH - m - b); o.lineTo(m, vpH - m); o.lineTo(m + b, vpH - m);
    o.moveTo(W - m - b, vpH - m); o.lineTo(W - m, vpH - m); o.lineTo(W - m, vpH - m - b);
    o.stroke();

    // HUD meta
    o.font = '500 20px "JetBrains Mono", monospace';
    o.fillStyle = "rgba(255,255,255,0.75)";
    o.textAlign = "left";
    o.textBaseline = "top";
    o.fillText("LOVE_LETTER.js", 38, 34);
    o.fillStyle = "rgba(255,255,255,0.52)";
    o.fillText(`words ${wordItems.length.toLocaleString()} · langs 52`, 38, 62);

    o.textAlign = "right";
    o.fillStyle = "rgba(255,255,255,0.75)";
    o.fillText("52 LANGUAGES", W - 38, 34);
    o.fillStyle = "rgba(255,130,190,0.85)";
    o.fillText("● MADE WITH CODE", W - 38, 62);

    // Floating serif poetic caption
    o.textAlign = "center";
    o.textBaseline = "middle";
    o.font = 'italic 500 44px "Cormorant Garamond", Georgia, serif';
    o.shadowColor = "rgba(0,0,0,0.95)";
    o.shadowBlur = 20;
    o.fillStyle = "rgba(255,255,255,0.97)";
    o.fillText("...till the letter became you.", W / 2, 136);
    o.shadowBlur = 0;

    // 3. Middle Zone: POV Hook Text
    const povMidY = vpH + 92;
    o.font = '700 34px "Inter", sans-serif';
    o.fillStyle = "#ffffff";
    o.fillText('POV: I wrote "I love you" 7,000 times...', W / 2, povMidY - 22);

    const line2A = "till the letter became ";
    const line2B = "you";
    const line2C = " 🤍";
    const wA = o.measureText(line2A).width;
    const wB = o.measureText(line2B).width;
    const wC = o.measureText(line2C).width;
    let startX = W / 2 - (wA + wB + wC) / 2;
    o.textAlign = "left";
    o.fillStyle = "#ffffff";
    o.fillText(line2A, startX, povMidY + 26); startX += wA;
    o.fillStyle = "#ff9bc7";
    o.fillText(line2B, startX, povMidY + 26); startX += wB;
    o.fillStyle = "#ffffff";
    o.fillText(line2C, startX, povMidY + 26);

    // 4. Bottom Zone: macOS VS Code Window
    const ex = 28, ey = vpH + 178, ew = W - 56, eh = H - ey - 58;
    const radius = 22;
    o.fillStyle = "#0b0c10";
    o.strokeStyle = "rgba(255,255,255,0.1)";
    o.lineWidth = 2;
    drawRoundedRect(o, ex, ey, ew, eh, radius);
    o.fill();
    o.stroke();

    // Header bar + traffic lights
    const hh = 54;
    o.strokeStyle = "rgba(255,255,255,0.06)";
    o.beginPath();
    o.moveTo(ex, ey + hh);
    o.lineTo(ex + ew, ey + hh);
    o.stroke();

    const dots = ["#ff5f56", "#ffbd2e", "#27c93f"];
    dots.forEach((col, i) => {
      o.fillStyle = col;
      o.beginPath();
      o.arc(ex + 32 + i * 26, ey + hh / 2, 7.5, 0, Math.PI * 2);
      o.fill();
    });

    o.font = '500 20px "JetBrains Mono", monospace';
    o.fillStyle = "rgba(255,255,255,0.36)";
    o.textAlign = "right";
    o.textBaseline = "middle";
    o.fillText("love-letter.js", ex + ew - 26, ey + hh / 2);

    // Code lines
    o.font = '400 24px "JetBrains Mono", monospace';
    o.textAlign = "left";
    CODE_LINES.forEach((line, i) => {
      const ly = ey + hh + 48 + i * 52;
      if (i === 3) {
        o.fillStyle = "rgba(255,110,180,0.08)";
        o.fillRect(ex + 2, ly - 24, ew - 4, 48);
        o.fillStyle = "rgba(255,110,180,0.65)";
        o.fillRect(ex + 2, ly - 24, 4, 48);
      }
      o.fillStyle = "rgba(255,255,255,0.24)";
      o.textAlign = "right";
      o.fillText(String(i + 1), ex + 44, ly);

      o.textAlign = "left";
      o.fillStyle = line.trimStart().startsWith("//")
        ? "#7c8598"
        : line.includes("loveIn") || line.includes("zoomOut") || line.includes("blackAndWhite")
        ? "#ffe28a"
        : "rgba(238,240,248,0.92)";
      o.fillText(line, ex + 66, ly);
    });

    // Footer bar inside code box
    o.fillStyle = "rgba(255,255,255,0.36)";
    o.font = '500 18px "JetBrains Mono", monospace';
    o.textAlign = "left";
    o.fillText("● live   LOVE_LETTER.js · 52 langs", ex + 26, ey + eh - 28);

    // Bottom tagline
    o.textAlign = "center";
    o.fillStyle = "rgba(255,255,255,0.34)";
    o.font = '500 18px "JetBrains Mono", monospace';
    o.fillText("I LOVE YOU IN 52 LANGUAGES · MADE WITH CODE", W / 2, H - 26);

    // Trigger download (prefer Web Share API on phones if available for easy Save to Photos)
    await new Promise((resolve) => {
      out.toBlob(async (blob) => {
        if (!blob) return resolve();
        const file = new File([blob], "LOVE_LETTER.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: "LOVE_LETTER.js" });
            return resolve();
          } catch (_) {
            // User cancelled share sheet or unsupported — fallback to anchor download
          }
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "LOVE_LETTER.png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        resolve();
      }, "image/png");
    });
  } finally {
    saveBtn.textContent = prevLabel;
    saveBtn.disabled = false;
  }
}

saveBtn.addEventListener("click", downloadPortraitPng);

// =========================================================================
// Record & Download Full 9:16 Video Loop (MP4 on Safari/modern Chrome, WebM fallback)
// =========================================================================
let isRecordingVideo = false;
let activeRecorder = null;

function pickBestVideoMime() {
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const candidates = isSafari
    ? [
        { mime: "video/mp4", ext: "mp4" },
        { mime: "video/webm", ext: "webm" },
      ]
    : [
        { mime: "video/webm;codecs=vp9", ext: "webm" },
        { mime: "video/webm;codecs=vp8", ext: "webm" },
        { mime: "video/webm", ext: "webm" },
        { mime: "video/mp4", ext: "mp4" },
      ];
  for (const c of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(c.mime)) {
      return c;
    }
  }
  return { mime: "", ext: "webm" };
}

function drawRoundedRect(c, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function showVideoReadyModal(blob, filename, baseMime) {
  const existing = document.getElementById("videoReadyBar");
  if (existing) existing.remove();

  const url = URL.createObjectURL(blob);
  const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
  const bar = document.createElement("div");
  bar.id = "videoReadyBar";
  bar.className = "video-ready-bar";

  const title = document.createElement("div");
  title.className = "video-ready-title";
  title.textContent = `Video Ready · ${filename} (${sizeMb} MB)`;

  const preview = document.createElement("video");
  preview.className = "video-ready-preview";
  preview.src = url;
  preview.controls = true;
  preview.playsInline = true;
  preview.autoplay = true;
  preview.muted = true;
  preview.loop = true;

  const actions = document.createElement("div");
  actions.className = "video-ready-actions";

  const dl = document.createElement("a");
  dl.className = "video-ready-btn";
  dl.href = url;
  dl.download = filename;
  dl.textContent = "Download";
  actions.appendChild(dl);

  try {
    const file = new File([blob], filename, { type: baseMime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      const shareBtn = document.createElement("button");
      shareBtn.className = "video-ready-btn secondary";
      shareBtn.type = "button";
      shareBtn.textContent = "Share / Save";
      shareBtn.addEventListener("click", async () => {
        try {
          await navigator.share({ files: [file], title: "LOVE_LETTER.js" });
        } catch (_) {}
      });
      actions.appendChild(shareBtn);
    }
  } catch (_) {}

  const closeBtn = document.createElement("button");
  closeBtn.className = "video-ready-btn secondary";
  closeBtn.type = "button";
  closeBtn.textContent = "Close";
  closeBtn.addEventListener("click", () => {
    preview.pause();
    bar.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  actions.appendChild(closeBtn);

  bar.appendChild(title);
  bar.appendChild(preview);
  bar.appendChild(actions);
  stage.appendChild(bar);
}

function drawReelCompositeFrame(rc, W, H, elapsed) {
  const vpH = Math.round(H * 0.605);
  rc.fillStyle = "#050507";
  rc.fillRect(0, 0, W, H);

  // 1. Copy live animated portrait viewport canvas crisp & centered
  rc.imageSmoothingEnabled = true;
  rc.imageSmoothingQuality = "high";
  rc.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, W, vpH);

  // Viewfinder brackets
  rc.strokeStyle = "rgba(255,255,255,0.28)";
  rc.lineWidth = 1.5;
  const m = 14, b = 16;
  rc.beginPath();
  rc.moveTo(m, m + b); rc.lineTo(m, m); rc.lineTo(m + b, m);
  rc.moveTo(W - m - b, m); rc.lineTo(W - m, m); rc.lineTo(W - m, m + b);
  rc.moveTo(m, vpH - m - b); rc.lineTo(m, vpH - m); rc.lineTo(m + b, vpH - m);
  rc.moveTo(W - m - b, vpH - m); rc.lineTo(W - m, vpH - m); rc.lineTo(W - m, vpH - m - b);
  rc.stroke();

  // Top HUD meta
  rc.font = '500 13px "JetBrains Mono", monospace';
  rc.textBaseline = "top";
  rc.textAlign = "left";
  rc.fillStyle = "rgba(255,255,255,0.78)";
  rc.fillText("LOVE_LETTER.js", 24, 22);
  rc.fillStyle = "rgba(255,255,255,0.55)";
  rc.fillText(hudWords.textContent, 24, 40);

  rc.textAlign = "right";
  rc.fillStyle = "rgba(255,255,255,0.78)";
  rc.fillText(hudClock.textContent, W - 24, 22);
  rc.fillStyle = "rgba(255,130,190,0.88)";
  rc.fillText(`● ${hudPhase.textContent}`, W - 24, 40);
  rc.fillStyle = "rgba(255,255,255,0.55)";
  rc.fillText(hudZoom.textContent, W - 24, 58);

  // Top poetic serif caption
  if (topCaption.classList.contains("visible") && topCaption.textContent) {
    rc.save();
    rc.textAlign = "center";
    rc.textBaseline = "middle";
    rc.font = 'italic 500 28px "Cormorant Garamond", Georgia, serif';
    rc.shadowColor = "rgba(0,0,0,0.95)";
    rc.shadowBlur = 14;
    rc.fillStyle = "rgba(255,255,255,0.97)";
    rc.fillText(topCaption.textContent, W / 2, 96);
    rc.restore();
  }

  // Live hover tooltip pill (if visible in viewport)
  if (wordTooltip.classList.contains("visible")) {
    const label = `${tooltipLang.textContent} · ${tooltipPhrase.textContent}`;
    const vpRect = viewportZone.getBoundingClientRect();
    const ttRect = wordTooltip.getBoundingClientRect();
    const tx = clamp((ttRect.left - vpRect.left) / Math.max(1, vpRect.width), 0.02, 0.62) * W;
    const ty = clamp((ttRect.top - vpRect.top) / Math.max(1, vpRect.height), 0.1, 0.88) * vpH;
    rc.save();
    rc.font = '600 13px "Inter", sans-serif';
    const tw = Math.min(W - tx - 16, rc.measureText(label).width + 20);
    rc.fillStyle = "rgba(14,14,18,0.88)";
    rc.strokeStyle = "rgba(255,255,255,0.18)";
    rc.lineWidth = 1;
    drawRoundedRect(rc, tx, ty, tw, 28, 7);
    rc.fill();
    rc.stroke();
    rc.fillStyle = "#fff";
    rc.textAlign = "left";
    rc.textBaseline = "middle";
    rc.fillText(label, tx + 10, ty + 14);
    rc.restore();
  }

  // Bottom progress bar inside viewport
  const labels = ["WORD", "PORTRAIT", "CURSOR", "LOOP", "WORD"];
  rc.font = '500 9px "JetBrains Mono", monospace';
  rc.fillStyle = "rgba(255,255,255,0.45)";
  rc.textBaseline = "bottom";
  labels.forEach((lbl, idx) => {
    const lx = 20 + (idx / (labels.length - 1)) * (W - 40);
    rc.textAlign = idx === 0 ? "left" : idx === labels.length - 1 ? "right" : "center";
    rc.fillText(lbl, lx, vpH - 18);
  });
  rc.fillStyle = "rgba(255,255,255,0.15)";
  rc.fillRect(20, vpH - 13, W - 40, 2.5);
  const pGrad = rc.createLinearGradient(20, 0, W - 20, 0);
  pGrad.addColorStop(0, "#ff7eb8");
  pGrad.addColorStop(1, "#ffe28a");
  rc.fillStyle = pGrad;
  rc.fillRect(20, vpH - 13, (W - 40) * clamp(elapsed / T_LOOP_END), 2.5);

  // 2. Middle Zone: POV Hook Caption
  const povY = vpH + 60;
  rc.textAlign = "center";
  rc.textBaseline = "middle";
  rc.font = '700 23px "Inter", sans-serif';
  rc.fillStyle = "#ffffff";
  rc.fillText('POV: I wrote "I love you" 7,000 times...', W / 2, povY - 14);

  const lA = "till the letter became ";
  const lB = "you";
  const lC = " 🤍";
  const wA = rc.measureText(lA).width;
  const wB = rc.measureText(lB).width;
  const wC = rc.measureText(lC).width;
  let sx = W / 2 - (wA + wB + wC) / 2;
  rc.textAlign = "left";
  rc.fillStyle = "#fff";
  rc.fillText(lA, sx, povY + 17); sx += wA;
  rc.fillStyle = "#ff9bc7";
  rc.fillText(lB, sx, povY + 17); sx += wB;
  rc.fillStyle = "#fff";
  rc.fillText(lC, sx, povY + 17);

  // 3. Bottom Zone: macOS VS Code Window
  const ex = 18, ey = vpH + 114, ew = W - 36, eh = H - ey - 38;
  rc.fillStyle = "#0b0c10";
  rc.strokeStyle = "rgba(255,255,255,0.1)";
  rc.lineWidth = 1.5;
  drawRoundedRect(rc, ex, ey, ew, eh, 15);
  rc.fill();
  rc.stroke();

  const hh = 36;
  rc.strokeStyle = "rgba(255,255,255,0.06)";
  rc.beginPath();
  rc.moveTo(ex, ey + hh);
  rc.lineTo(ex + ew, ey + hh);
  rc.stroke();

  ["#ff5f56", "#ffbd2e", "#27c93f"].forEach((col, i) => {
    rc.fillStyle = col;
    rc.beginPath();
    rc.arc(ex + 22 + i * 18, ey + hh / 2, 5, 0, Math.PI * 2);
    rc.fill();
  });

  rc.font = '500 13px "JetBrains Mono", monospace';
  rc.fillStyle = "rgba(255,255,255,0.36)";
  rc.textAlign = "right";
  rc.textBaseline = "middle";
  rc.fillText("love-letter.js", ex + ew - 18, ey + hh / 2);

  // Typed code lines synchronized with elapsed
  const totalChars = CODE_LINES.reduce((s, l) => s + l.length, 0);
  let remaining = Math.floor(clamp((elapsed - 0.2) / 16.5) * totalChars);
  rc.font = '400 16px "JetBrains Mono", monospace';
  CODE_LINES.forEach((full, i) => {
    if (remaining <= 0 && i > 0) return;
    const shown = full.slice(0, Math.min(full.length, Math.max(0, remaining)));
    const isActive = remaining > 0 && remaining <= full.length;
    remaining -= full.length;

    const ly = ey + hh + 32 + i * 35;
    if (isActive) {
      rc.fillStyle = "rgba(255,110,180,0.08)";
      rc.fillRect(ex + 2, ly - 16, ew - 4, 32);
      rc.fillStyle = "rgba(255,110,180,0.65)";
      rc.fillRect(ex + 2, ly - 16, 3, 32);
    }
    rc.fillStyle = "rgba(255,255,255,0.24)";
    rc.textAlign = "right";
    rc.fillText(String(i + 1), ex + 30, ly);

    rc.textAlign = "left";
    rc.fillStyle = full.trimStart().startsWith("//")
      ? "#7c8598"
      : full.includes("loveIn") || full.includes("zoomOut") || full.includes("blackAndWhite")
      ? "#ffe28a"
      : "rgba(238,240,248,0.92)";
    rc.fillText(shown + (isActive ? "▌" : ""), ex + 44, ly);
  });

  rc.fillStyle = "rgba(255,255,255,0.36)";
  rc.font = '500 12px "JetBrains Mono", monospace';
  rc.textAlign = "left";
  rc.fillText(`● live   ${footerStatus.textContent}`, ex + 18, ey + eh - 18);

  rc.textAlign = "center";
  rc.fillStyle = "rgba(255,255,255,0.34)";
  rc.font = '500 12px "JetBrains Mono", monospace';
  rc.fillText("I LOVE YOU IN 52 LANGUAGES · MADE WITH CODE", W / 2, H - 17);
}

async function recordAndDownloadVideo() {
  if (!portraitCanvas) return;

  // Allow clicking again while recording to cancel cleanly
  if (isRecordingVideo && activeRecorder) {
    activeRecorder.stop();
    isRecordingVideo = false;
    videoBtn.textContent = "Video";
    videoBtn.classList.remove("active");
    return;
  }

  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    alert("Your browser does not support in-page video recording. Try Chrome, Edge, or Safari.");
    return;
  }

  const chosen = pickBestVideoMime();
  const W = 720;
  const H = 1280;
  const recCanvas = document.createElement("canvas");
  recCanvas.width = W;
  recCanvas.height = H;
  // Attach offscreen to DOM so Chrome/Android/Safari never throttle captureStream()
  recCanvas.style.cssText =
    "position:fixed;left:-9999px;top:0;width:1px;height:1px;pointer-events:none;opacity:0;";
  document.body.appendChild(recCanvas);
  const rc = recCanvas.getContext("2d");

  let stream;
  try {
    stream = recCanvas.captureStream(30);
  } catch (err) {
    recCanvas.remove();
    alert("Video capture is not supported in this browser: " + (err && err.message ? err.message : err));
    return;
  }

  const options = chosen.mime
    ? { mimeType: chosen.mime, videoBitsPerSecond: 4000000 }
    : { videoBitsPerSecond: 4000000 };

  let recorder;
  try {
    recorder = new MediaRecorder(stream, options);
  } catch (_) {
    try {
      recorder = new MediaRecorder(stream);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      recCanvas.remove();
      alert("Could not start video recorder: " + (err && err.message ? err.message : err));
      return;
    }
  }

  const chunks = [];
  const cleanup = () => {
    isRecordingVideo = false;
    activeRecorder = null;
    videoBtn.textContent = "Video";
    videoBtn.classList.remove("active");
    stream.getTracks().forEach((t) => t.stop());
    recCanvas.remove();
  };

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onerror = () => {
    cleanup();
    alert("Video recording failed on this browser. Try Chrome/Safari or Clean mode + screen record.");
  };

  recorder.onstop = () => {
    cleanup();
    if (!chunks.length) {
      alert("No video data was captured. Please try again or use Clean mode + screen record.");
      return;
    }
    const rawMime = chosen.mime || chunks[0].type || "video/webm";
    const baseMime = rawMime.split(";")[0].trim() || "video/webm";
    const ext = baseMime.includes("mp4") ? "mp4" : "webm";
    const filename = `LOVE_LETTER.${ext}`;
    const blob = new Blob(chunks, { type: baseMime });
    showVideoReadyModal(blob, filename, baseMime);
  };

  // Start fresh from 00:00 and draw initial frame before starting MediaRecorder
  isRecordingVideo = true;
  activeRecorder = recorder;
  videoBtn.classList.add("active");
  restartLoop();
  const track = stream.getVideoTracks()[0];

  try {
    drawReelCompositeFrame(rc, W, H, 0);
    if (track && typeof track.requestFrame === "function") track.requestFrame();
  } catch (err) {
    cleanup();
    alert("Frame render error: " + (err && err.message ? err.message : err));
    return;
  }

  const recStart = performance.now();
  recorder.start(250);

  const pump = () => {
    if (!isRecordingVideo) return;
    const elapsed = (performance.now() - recStart) / 1000;
    const pct = Math.min(100, Math.round((elapsed / T_LOOP_END) * 100));
    videoBtn.textContent = `Rec ${pct}%`;
    try {
      drawReelCompositeFrame(rc, W, H, Math.min(elapsed, T_LOOP_END));
      if (track && typeof track.requestFrame === "function") track.requestFrame();
    } catch (err) {
      cleanup();
      alert("Frame render error: " + (err && err.message ? err.message : err));
      return;
    }

    if (elapsed >= T_LOOP_END) {
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    requestAnimationFrame(pump);
  };
  requestAnimationFrame(pump);
}

videoBtn.addEventListener("click", recordAndDownloadVideo);

invertBtn.addEventListener("click", async () => {
  if (!currentImage) return;
  invertBrightness = !invertBrightness;
  invertBtn.classList.toggle("active", invertBrightness);
  await loadAndRenderSource(currentImage);
});

cleanBtn.addEventListener("click", () => {
  const active = stage.classList.toggle("clean-mode");
  cleanBtn.classList.toggle("active", active);
});

["dragenter", "dragover"].forEach((evt) => {
  stage.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });
});

["dragleave", "drop"].forEach((evt) => {
  stage.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
  });
});

stage.addEventListener("drop", (e) => {
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) handleFile(file);
});

function updatePointer(e) {
  const rect = viewportZone.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  pointer.nx = clamp((cx - rect.left) / rect.width, 0, 1);
  pointer.ny = clamp((cy - rect.top) / rect.height, 0, 1);
  pointer.active = true;
  pointer.lastMove = performance.now();
}

viewportZone.addEventListener("mousemove", updatePointer);
viewportZone.addEventListener("mouseleave", () => {
  pointer.active = false;
});
viewportZone.addEventListener("touchmove", updatePointer, { passive: true });
window.addEventListener("resize", resizeCanvas);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", resizeCanvas);
}

// Init
resizeCanvas();
