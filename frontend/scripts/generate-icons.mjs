#!/usr/bin/env node
// kurashio のアプリアイコンを、ホームの島と同じシオのドット絵から一括生成する（#974）。
// 形は lib/pixel-island-sprites.ts の SHIO_BODY、色は lib/pixel-island.ts の PALETTE（昼）が正で、
// 元画像は持たない。
//
// sharp は Next.js が連れてくる既存の依存なので、`npm ci` 済みなら追加インストールは要らない。
//
//   node scripts/generate-icons.mjs

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = join(ROOT, "public");
const APP_DIR = join(ROOT, "app");
// iOSアプリ（#526）とWatchアプリのアイコン。Xcodeは1024pxの1枚から各サイズを作る
const IOS_ICONS = ["Kurashio", "KurashioWatch"].map((target) =>
  join(dirname(ROOT), "ios", target, "Assets.xcassets", "AppIcon.appiconset", "kurashio-app-icon-1024.png"),
);

// TypeScript を読み込まずに、定義の文字列から取り出す。見つからなければ落とす
const spriteSource = await readFile(join(ROOT, "lib", "pixel-island-sprites.ts"), "utf8");
const shioBlock = spriteSource.match(/SHIO_BODY[^=]*=\s*\{[^}]*?rows:\s*\[([^\]]*)\]/)?.[1];
const SHIO_ROWS = [...(shioBlock ?? "").matchAll(/"([^"]*)"/g)].map((m) => m[1]);
const paletteSource = await readFile(join(ROOT, "lib", "pixel-island.ts"), "utf8");
const PALETTE = Object.fromEntries(
  [...paletteSource.matchAll(/^ {2}(\w): \["(#[0-9a-f]{6})"/gm)].map((m) => [m[1], m[2]]),
);
if (SHIO_ROWS.length === 0) throw new Error("SHIO_BODY の行を読み取れません");

// アイコンは 32×32 マス。1024px で1マス=32px、32px で1マス=1px になる
const GRID = 32;
const SHIO_ORIGIN = { x: 8, y: 7 };

const rect = (x, y, width, height, fill) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>`;

function color(key) {
  if (!PALETTE[key]) throw new Error(`PALETTE に ${key} がありません`);
  return PALETTE[key];
}

/** 空・雲・草地・崖。ホームの島と同じ世界にする */
function background() {
  let out =
    rect(0, 0, GRID, GRID, color("S")) +
    rect(3, 6, 7, 1, color("c")) +
    rect(4, 5, 4, 1, color("c")) +
    rect(23, 9, 6, 1, color("c")) +
    rect(24, 8, 3, 1, color("c")) +
    rect(0, 22, GRID, 1, color("l")) +
    rect(0, 23, GRID, 4, color("g")) +
    rect(0, 27, GRID, 1, color("d"));
  for (let x = 0; x < GRID; x += 4) {
    out += rect(x, 28, 2, 4, color("o")) + rect(x + 2, 28, 2, 4, color("n"));
  }
  return out;
}

function shio() {
  return SHIO_ROWS.flatMap((row, y) =>
    // 横に続く同じ色を1つの矩形にまとめる
    [...row.matchAll(/([^.])\1*/g)].map((run) =>
      rect(SHIO_ORIGIN.x + run.index, SHIO_ORIGIN.y + y, run[0].length, 1, color(run[1])),
    ),
  ).join("");
}

// ドットの境目がにじまないよう、必ず1マスが整数pxになる大きさで描いてから縮める
function render(size) {
  const base = Math.ceil(size / GRID) * GRID;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${base}" height="${base}" ` +
    `viewBox="0 0 ${GRID} ${GRID}" shape-rendering="crispEdges">${background()}${shio()}</svg>`;
  return sharp(Buffer.from(svg)).resize(size, size, { kernel: "lanczos3" });
}

// 角丸にするもの（ブラウザのタブ・Android の purpose: "any"）と、全面塗りのままにするもの
// （iOS のホーム画面・maskable。角は端末が切り抜く）を分ける。
// シオは maskable の安全円（中心から一辺の0.40）に収まる位置に置いている。
// ファイル名は絵柄を変えるたびに付け替える（端末が同じURLのアイコンをキャッシュし続けるため）。
const ICON_OUTPUTS = [
  { path: join(PUBLIC_DIR, "kurashio-shio-icon-512.png"), size: 512, rounded: true },
  { path: join(PUBLIC_DIR, "kurashio-shio-icon-192.png"), size: 192, rounded: true },
  { path: join(PUBLIC_DIR, "kurashio-shio-maskable-512.png"), size: 512, rounded: false },
  { path: join(PUBLIC_DIR, "kurashio-shio-apple-touch-icon.png"), size: 180, rounded: false },
  { path: join(PUBLIC_DIR, "kurashio-shio-favicon.png"), size: 32, rounded: true },
  { path: join(APP_DIR, "apple-icon.png"), size: 180, rounded: false },
  { path: join(APP_DIR, "icon.png"), size: 32, rounded: true },
  ...IOS_ICONS.map((path) => ({ path, size: 1024, rounded: false })),
];

for (const { path, size, rounded } of ICON_OUTPUTS) {
  let image = render(size);
  if (rounded) {
    const radius = Math.round(size * 0.22);
    const mask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
        `<rect width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></svg>`,
    );
    image = sharp(await image.png().toBuffer()).composite([{ input: mask, blend: "dest-in" }]);
  } else {
    // iOSアプリのアイコンは透明度の層を持てない
    image = image.removeAlpha();
  }
  await image.png({ compressionLevel: 9 }).toFile(path);
  console.log(`Wrote ${path} (${size}x${size})`);
}
