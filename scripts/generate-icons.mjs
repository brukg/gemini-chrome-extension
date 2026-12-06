import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(ROOT, 'public', 'icons');
const SIZES = [16, 32, 48, 128];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter type None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleGradient(t) {
  const clamped = Math.max(0, Math.min(1, t));
  // #1a73e8 -> #6c5ce7 -> #a855f7
  if (clamped < 0.5) {
    const k = clamped * 2;
    return [lerp(26, 108, k), lerp(115, 92, k), lerp(232, 231, k)];
  }
  const k = (clamped - 0.5) * 2;
  return [lerp(108, 168, k), lerp(92, 85, k), lerp(231, 247, k)];
}

function inRoundedRect(nx, ny, halfSize, radius) {
  const ax = Math.abs(nx) - (halfSize - radius);
  const ay = Math.abs(ny) - (halfSize - radius);
  if (ax <= 0 && ay <= 0) return true;
  if (ax <= 0) return Math.abs(ny) <= halfSize;
  if (ay <= 0) return Math.abs(nx) <= halfSize;
  return ax * ax + ay * ay <= radius * radius;
}

function inSparkle(nx, ny, radius) {
  const ax = Math.abs(nx) / radius;
  const ay = Math.abs(ny) / radius;
  if (ax > 1 || ay > 1) return false;
  // Crisp 4-point Gemini astroid sparkle
  return Math.pow(ax, 0.55) + Math.pow(ay, 0.55) <= 1.0;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 supersampling
  const halfBadge = 0.44;
  const cornerRadius = 0.14;
  const sparkleRadius = 0.30;
  const miniOffsetX = 0.25;
  const miniOffsetY = -0.25;
  const miniRadius = 0.085;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) / size - 0.5;
          const py = (y + (sy + 0.5) / ss) / size - 0.5;

          if (!inRoundedRect(px, py, halfBadge, cornerRadius)) {
            continue;
          }

          const gradT = (px + py + 0.88) / 1.76;
          let [r, g, b] = sampleGradient(gradT);

          // Subtle top-left gloss highlight
          const gloss = Math.max(0, 1 - Math.hypot(px + 0.18, py + 0.22) * 1.65);
          r = lerp(r, 255, gloss * 0.14);
          g = lerp(g, 255, gloss * 0.14);
          b = lerp(b, 255, gloss * 0.14);

          if (inSparkle(px, py, sparkleRadius) || inSparkle(px - miniOffsetX, py - miniOffsetY, miniRadius)) {
            r = 255;
            g = 255;
            b = 255;
          }

          sumR += r;
          sumG += g;
          sumB += b;
          sumA += 255;
        }
      }

      const samples = ss * ss;
      const idx = (y * size + x) * 4;
      if (sumA === 0) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      } else {
        rgba[idx] = Math.round(sumR / samples);
        rgba[idx + 1] = Math.round(sumG / samples);
        rgba[idx + 2] = Math.round(sumB / samples);
        rgba[idx + 3] = Math.round(sumA / samples);
      }
    }
  }

  return encodePng(size, size, rgba);
}

export function ensureIcons() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  for (const size of SIZES) {
    const outPath = path.join(ICONS_DIR, `icon-${size}.png`);
    const png = renderIcon(size);
    fs.writeFileSync(outPath, png);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  ensureIcons();
  console.log(`Generated PNG icons (${SIZES.join(', ')}px) in ${ICONS_DIR}`);
}
