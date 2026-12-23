import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';

if (process.platform !== 'win32') {
  console.log(
    'Icon regeneration uses Windows System.Drawing; using pre-built build/appicon.png, build/windows/icon.ico, and frontend/public/favicon.png.'
  );
  process.exit(0);
}

const rootDir = path.resolve(import.meta.dirname, '..');
const buildDir = path.join(rootDir, 'build');
const windowsDir = path.join(buildDir, 'windows');
const publicDir = path.join(rootDir, 'frontend', 'public');
const srcPath = fs.existsSync(path.join(buildDir, 'icon-source.png'))
  ? path.join(buildDir, 'icon-source.png')
  : path.join(buildDir, 'icon-source.jpg');

if (!fs.existsSync(srcPath)) {
  console.error(`Missing source artwork at ${srcPath}`);
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'termgod-icons-'));

const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$srcPath = '${srcPath.replace(/'/g, "''")}'
$outDir = '${tmpDir.replace(/'/g, "''")}'

$srcImg = [System.Drawing.Image]::FromFile($srcPath)
try {
  $full = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $gf = [System.Drawing.Graphics]::FromImage($full)
    try {
      $gf.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $gf.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $gf.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $gf.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $ia = New-Object System.Drawing.Imaging.ImageAttributes
      try {
        $ia.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
        $dest = New-Object System.Drawing.Rectangle(0, 0, 1024, 1024)
        $gf.DrawImage($srcImg, $dest, 0, 0, $srcImg.Width, $srcImg.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)
      } finally {
        $ia.Dispose()
      }
    } finally {
      $gf.Dispose()
    }

    $masked = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
      $gm = [System.Drawing.Graphics]::FromImage($masked)
      try {
        $gm.Clear([System.Drawing.Color]::Transparent)
        $gm.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $gm.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $gm.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
        try {
          $ins = 40; $w = 944; $d = 432
          $gp.AddArc($ins, $ins, $d, $d, 180, 90)
          $gp.AddArc($ins + $w - $d, $ins, $d, $d, 270, 90)
          $gp.AddArc($ins + $w - $d, $ins + $w - $d, $d, $d, 0, 90)
          $gp.AddArc($ins, $ins + $w - $d, $d, $d, 90, 90)
          $gp.CloseFigure()
          $brush = New-Object System.Drawing.TextureBrush($full)
          try {
            $gm.FillPath($brush, $gp)
          } finally {
            $brush.Dispose()
          }
        } finally {
          $gp.Dispose()
        }
      } finally {
        $gm.Dispose()
      }

      foreach ($sz in @(16, 24, 32, 48, 64, 128, 256, 512, 1024)) {
        $pngOut = Join-Path $outDir ("$sz.png")
        $targetBmp = $null
        $ownsTarget = $false
        if ($sz -eq 1024) {
          $targetBmp = $masked
        } else {
          $targetBmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
          $ownsTarget = $true
          $gb = [System.Drawing.Graphics]::FromImage($targetBmp)
          try {
            $gb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $gb.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $gb.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $gb.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $ia2 = New-Object System.Drawing.Imaging.ImageAttributes
            try {
              $ia2.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
              $gb.DrawImage($masked, (New-Object System.Drawing.Rectangle(0, 0, $sz, $sz)), 0, 0, 1024, 1024, [System.Drawing.GraphicsUnit]::Pixel, $ia2)
            } finally {
              $ia2.Dispose()
            }
          } finally {
            $gb.Dispose()
          }
        }

        try {
          $targetBmp.Save($pngOut, [System.Drawing.Imaging.ImageFormat]::Png)
          $rect = New-Object System.Drawing.Rectangle(0, 0, $sz, $sz)
          $data = $targetBmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
          try {
            $rowBytes = $sz * 4
            $outBytes = New-Object byte[] ($rowBytes * $sz)
            $tmpRow = New-Object byte[] $rowBytes
            for ($y = 0; $y -lt $sz; $y++) {
              $srcPtr = [IntPtr]::Add($data.Scan0, $y * $data.Stride)
              [System.Runtime.InteropServices.Marshal]::Copy($srcPtr, $tmpRow, 0, $rowBytes)
              [System.Buffer]::BlockCopy($tmpRow, 0, $outBytes, $y * $rowBytes, $rowBytes)
            }
            [System.IO.File]::WriteAllBytes((Join-Path $outDir ("$sz.bgra")), $outBytes)
          } finally {
            $targetBmp.UnlockBits($data)
          }
        } finally {
          if ($ownsTarget) { $targetBmp.Dispose() }
        }
      }
    } finally {
      $masked.Dispose()
    }
  } finally {
    $full.Dispose()
  }
} finally {
  $srcImg.Dispose()
}
`;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeTightPngFromBgra(size, bgraTopDown) {
  const stride = size * 4;
  const raw = Buffer.alloc(size * (1 + stride));
  for (let y = 0; y < size; y++) {
    const srcOff = y * stride;
    const dstOff = y * (1 + stride);
    raw[dstOff] = 1; // Sub filter
    for (let x = 0; x < size; x++) {
      const p = srcOff + x * 4;
      const b = bgraTopDown[p];
      const g = bgraTopDown[p + 1];
      const r = bgraTopDown[p + 2];
      const a = bgraTopDown[p + 3];
      const lb = x > 0 ? bgraTopDown[p - 4] : 0;
      const lg = x > 0 ? bgraTopDown[p - 3] : 0;
      const lr = x > 0 ? bgraTopDown[p - 2] : 0;
      const la = x > 0 ? bgraTopDown[p - 1] : 0;
      const out = dstOff + 1 + x * 4;
      raw[out] = (r - lr) & 0xff;
      raw[out + 1] = (g - lg) & 0xff;
      raw[out + 2] = (b - lb) & 0xff;
      raw[out + 3] = (a - la) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildBmpDibEntry(size, bgraTopDown) {
  const rowBytes = size * 4;
  const xorBuf = Buffer.alloc(rowBytes * size);
  const andStride = Math.ceil(size / 32) * 4;
  const andBuf = Buffer.alloc(andStride * size);

  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * rowBytes;
    bgraTopDown.copy(xorBuf, y * rowBytes, srcRow, srcRow + rowBytes);
    for (let x = 0; x < size; x++) {
      const alpha = bgraTopDown[srcRow + x * 4 + 3];
      if (alpha === 0) {
        const byteIdx = y * andStride + (x >> 3);
        andBuf[byteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(xorBuf.length + andBuf.length, 20);
  return Buffer.concat([header, xorBuf, andBuf]);
}

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dir = [];
  const bodies = [];
  for (const [size, data] of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dir.push(entry);
    bodies.push(data);
    offset += data.length;
  }
  return Buffer.concat([header, ...dir, ...bodies]);
}

try {
  const encodedCmd = Buffer.from(psScript, 'utf16le').toString('base64');
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCmd], {
    stdio: 'inherit',
  });

  const pngBySize = {};
  const bgraBySize = {};
  for (const sz of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
    const rawBgra = fs.readFileSync(path.join(tmpDir, `${sz}.bgra`));
    const psPng = fs.readFileSync(path.join(tmpDir, `${sz}.png`));
    const tightPng = encodeTightPngFromBgra(sz, rawBgra);
    bgraBySize[sz] = rawBgra;
    pngBySize[sz] = tightPng.length <= psPng.length ? tightPng : psPng;
  }

  const icoBuf = buildIco([
    [16, buildBmpDibEntry(16, bgraBySize[16])],
    [24, buildBmpDibEntry(24, bgraBySize[24])],
    [32, buildBmpDibEntry(32, bgraBySize[32])],
    [48, buildBmpDibEntry(48, bgraBySize[48])],
    [64, buildBmpDibEntry(64, bgraBySize[64])],
    [128, buildBmpDibEntry(128, bgraBySize[128])],
    [256, pngBySize[256]],
  ]);

  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(windowsDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });

  fs.writeFileSync(path.join(buildDir, 'appicon.png'), pngBySize[1024]);
  fs.writeFileSync(path.join(windowsDir, 'icon.ico'), icoBuf);
  fs.writeFileSync(path.join(publicDir, 'favicon.png'), pngBySize[256]);

  console.log(
    `Generated icons: build/appicon.png (${pngBySize[1024].length} B), build/windows/icon.ico (${icoBuf.length} B), frontend/public/favicon.png (${pngBySize[256].length} B)`
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
