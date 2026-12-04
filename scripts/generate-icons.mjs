import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, '../assets/icons');
const LOGO_SOURCE = path.join(ICONS_DIR, 'logo-source.jpg');
const SIZES = [16, 32, 48, 128];

fs.mkdirSync(ICONS_DIR, { recursive: true });

function generateFromSourceImage(sourcePath) {
  if (process.platform === 'win32') {
    const psScript = `
Add-Type -AssemblyName System.Drawing
$srcPath = '${sourcePath.replace(/'/g, "''")}'
$outDir = '${ICONS_DIR.replace(/'/g, "''")}'
$src = [System.Drawing.Image]::FromFile($srcPath)
try {
  foreach ($sz in @(16, 32, 48, 128)) {
    $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.Clear([System.Drawing.Color]::Transparent)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

      $path = New-Object System.Drawing.Drawing2D.GraphicsPath
      $path.AddEllipse(0, 0, $sz, $sz)
      $g.SetClip($path)
      $g.DrawImage($src, 0, 0, $sz, $sz)
      $path.Dispose()

      $outFile = Join-Path $outDir ("icon-" + $sz + ".png")
      $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $g.Dispose()
      $bmp.Dispose()
    }
  }
} finally {
  $src.Dispose()
}
`;
    const res = spawnSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { encoding: 'utf8' }
    );
    if (res.status === 0) {
      return true;
    }
    throw new Error(`Failed to render icons from ${sourcePath}: ${res.stderr || res.stdout}`);
  }
  return false;
}

if (fs.existsSync(LOGO_SOURCE)) {
  if (generateFromSourceImage(LOGO_SOURCE)) {
    console.log('Generated PNG icons (16, 32, 48, 128) from assets/icons/logo-source.jpg');
    process.exit(0);
  }
}

// Fallback procedural PNG encoder when no logo-source image is present
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of SIZES) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      buf[idx] = 15;
      buf[idx + 1] = 23;
      buf[idx + 2] = 42;
      buf[idx + 3] = 255;
    }
  }
  fs.writeFileSync(path.join(ICONS_DIR, `icon-${size}.png`), encodePNG(size, size, buf));
}
console.log('Generated fallback PNG icons (16, 32, 48, 128) in assets/icons/');
