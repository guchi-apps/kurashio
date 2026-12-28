import {
  HOUSE,
  ISLAND_BASE,
  PIER,
  PINE_BACK,
  PINE_FRONT,
  SHIO_BODY,
  type Sprite,
} from "@/lib/pixel-island-sprites";

/**
 * ドット絵の島の描画（#944）。
 *
 * 144×126 の基準グリッドへ色番号を置き、最後に時間帯の色へ変える。粒の大きさを揃えるため、
 * 描くのは常に「1ドット＝1マス」の配列で、拡大は表示側（`components/pixel-island.tsx`）が
 * 端末の画素の整数倍で行う。横に広い画面では空と海を左右へ伸ばす（島は伸ばさない）。
 */

export const ISLAND_WIDTH = 144;
export const ISLAND_HEIGHT = 126;
const HORIZON_Y = 46;

export type TimeOfDay = "day" | "evening" | "night";

/** シオの様子。室内環境から `resolveShioMood()` が決める */
export type ShioMood = "calm" | "hot" | "cold" | "stuffy" | "sleepy" | "waiting";

/** 色番号（1文字）ごとの [朝・昼, 夕方, 夜] */
export const PALETTE: Record<string, readonly [string, string, string]> = {
  K: ["#253e3f", "#432e46", "#19243e"], // 輪郭
  d: ["#32705a", "#405353", "#1e4249"], // 葉・草の影
  m: ["#609c51", "#828341", "#295b56"],
  g: ["#a0cc58", "#c0a847", "#407963"], // 草地
  l: ["#c9df70", "#e3bf59", "#669563"],
  s: ["#789844", "#99703e", "#335852"], // 地面に落ちる影
  b: ["#935543", "#783f40", "#543952"], // 崖・木材
  n: ["#c18350", "#b36341", "#825350"],
  o: ["#f2b76c", "#ec9454", "#ac7357"],
  y: ["#f8d47b", "#ffbf68", "#c3a579"],
  f: ["#bff2dd", "#ffd59e", "#83a5bd"], // 波・滝
  w: ["#80d8d6", "#b997ad", "#356084"],
  e: ["#54b9c6", "#837da6", "#254566"], // 海
  D: ["#31798a", "#615780", "#213451"],
  S: ["#a2dfef", "#ffaf8e", "#29355e"], // 空
  c: ["#d7f2e9", "#ffda9b", "#495782"], // 雲
  u: ["#fff9e9", "#ffe79b", "#fff6d9"], // 太陽・月
  W: ["#fff9e9", "#fff6d9", "#fff6d9"], // シオ・花
  p: ["#ff9c84", "#f48b78", "#ff9c84"],
  r: ["#ee6b4d", "#f46138", "#b35750"], // 屋根・実・ハート
  R: ["#c4513d", "#af3940", "#733853"],
  L: ["#d7f2e9", "#ffe79b", "#ffd56c"], // 窓の灯り
};

const TIME_INDEX: Record<TimeOfDay, 0 | 1 | 2> = { day: 0, evening: 1, night: 2 };

/** 記録日数で増えるもの。日数は「記録のある日」の通算 */
export interface IslandMilestone {
  day: number;
  key: string;
  message: string;
}

export const ISLAND_MILESTONES: readonly IslandMilestone[] = [
  { day: 1, key: "island", message: "島に着いたよ。よろしくね。" },
  { day: 2, key: "flower1", message: "最初の花が咲いたよ。" },
  { day: 3, key: "flower2", message: "花がふたつになった。" },
  { day: 4, key: "flower3", message: "高台にも花が咲いたよ。" },
  { day: 5, key: "flower4", message: "石段のそばに花が咲いた。" },
  { day: 6, key: "flower5", message: "手前の草地にも花が咲いた。" },
  { day: 7, key: "pineBack", message: "高台の木が増えたよ。" },
  { day: 10, key: "flower6", message: "滝のそばに花が咲いたよ。" },
  { day: 14, key: "fruit1", message: "木に実がなったよ。" },
  { day: 18, key: "fruit2", message: "実がふたつになった。" },
  { day: 22, key: "fruit3", message: "実がたくさんなったよ。" },
  { day: 30, key: "house", message: "丘の上に家ができた。" },
  { day: 40, key: "flower7", message: "家のまわりに花が咲いた。" },
  { day: 50, key: "flower8", message: "花畑みたいになってきた。" },
  { day: 60, key: "pineFront", message: "果樹のうしろに木が育ったよ。" },
  { day: 75, key: "flower9", message: "海のそばにも花が咲いた。" },
  { day: 90, key: "pier", message: "桟橋ができたよ。" },
  { day: 120, key: "boat", message: "小舟がやってきた。" },
  { day: 180, key: "lantern", message: "石段に灯りがついたよ。" },
  { day: 365, key: "flag", message: "1年の記念に旗を立てたよ。" },
];

const FLOWERS: Record<string, readonly [number, number]> = {
  flower1: [41, 82],
  flower2: [67, 75],
  flower3: [58, 56],
  flower4: [98, 82],
  flower5: [51, 89],
  flower6: [105, 48],
  flower7: [68, 57],
  flower8: [24, 86],
  flower9: [92, 88],
};

const FRUITS: Record<string, readonly [number, number]> = {
  fruit1: [40, 67],
  fruit2: [26, 66],
  fruit3: [36, 60],
};

const FLOWER_ROWS = [".W.", "WyW", ".W.", "dmd", ".d."];
const FRUIT_ROWS = [".K..", "WrR.", "RrR.", ".R.."];
const HEART_ROWS = [".rr.rr.", "rWrrrrr", "rrrrrrr", ".rrrrr.", "..rrr..", "...r..."];
const BOAT_ROWS = [
  "........K.......",
  "........KK......",
  "........KWK.....",
  "........KWWK....",
  "........KWWWK...",
  "........KWWWWK..",
  "........KKKKKKK.",
  "........K.......",
  "KKKKKKKKKKKKKKKK",
  "KooooooooooooooK",
  ".KnnnnnnnnnnnnK.",
  "..KKKKKKKKKKKK..",
  ".wwffffwwffffww.",
];
const LANTERN_ROWS = ["KKK", "KLK", "KKK", ".b.", ".b.", ".b."];
const FLAG_ROWS = [
  "Krrr....",
  "Krrrrrr.",
  "KrrWrrrr",
  "Krrrrrr.",
  "Krrr....",
  "K.......",
  "K.......",
  "K.......",
  "K.......",
  "K.......",
];

/** シオの居場所（基準の位置からのずれ）。日ごとに変わる */
const SHIO_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [8, 5],
  [-7, 2],
  [38, 3],
];

const CLOUD_ROWS: readonly (readonly [number, number])[] = [
  [6, 10],
  [5, 12],
  [5, 18],
  [4, 20],
  [4, 20],
  [0, 26],
  [0, 26],
];
const CLOUDS: readonly (readonly [number, number])[] = [
  [47, 8],
  [5, 19],
  [109, 31],
  [168, 14],
  [226, 25],
  [283, 9],
];
const CLOUD_LOOP = 340;

/** 同じ番号なら必ず同じ値になる 0〜1 の数。星や波の位置に使い、描くたびに散らばらせない */
function noise(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function isIslandItemUnlocked(key: string, days: number): boolean {
  const milestone = ISLAND_MILESTONES.find((item) => item.key === key);
  return milestone != null && days >= milestone.day;
}

export interface IslandSceneOptions {
  /** 描く横のマス数（144以上）。広いぶんは空と海で埋める */
  columns: number;
  /** 記録のある日の通算 */
  days: number;
  time: TimeOfDay;
  mood: ShioMood;
  /** アニメーションのコマ番号。止めるときは 0 のまま */
  frame: number;
  /** タップしてからのコマ数。反応していなければ null */
  greetFrame: number | null;
}

/** 島を色番号の配列に描く。長さは `columns × ISLAND_HEIGHT` */
export function drawIslandScene(options: IslandSceneOptions): string[] {
  const { days, time, mood, frame, greetFrame } = options;
  const columns = Math.max(ISLAND_WIDTH, Math.floor(options.columns));
  const left = Math.floor((columns - ISLAND_WIDTH) / 2);
  const cells = new Array<string>(columns * ISLAND_HEIGHT);

  const put = (x: number, y: number, color: string) => {
    const cx = x + left;
    if (cx < 0 || cx >= columns || y < 0 || y >= ISLAND_HEIGHT) return;
    cells[y * columns + cx] = color;
  };
  const hline = (x: number, y: number, length: number, color: string) => {
    for (let i = 0; i < length; i += 1) put(x + i, y, color);
  };
  const drawRows = (rows: readonly string[], x: number, y: number) => {
    rows.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx += 1) {
        if (row[dx] !== ".") put(x + dx, y + dy, row[dx]);
      }
    });
  };
  const drawSprite = (sprite: Sprite) => drawRows(sprite.rows, sprite.x, sprite.y);
  const has = (key: string) => isIslandItemUnlocked(key, days);

  // 空と海
  for (let y = 0; y < ISLAND_HEIGHT; y += 1) {
    const color = y < HORIZON_Y ? "S" : y === HORIZON_Y ? "w" : "e";
    cells.fill(color, y * columns, (y + 1) * columns);
  }
  if (time === "night") {
    const stars = Math.round(columns / 5);
    for (let i = 0; i < stars; i += 1) {
      if (noise(i + frame * 0.0001 + Math.floor((frame + i * 7) / 24)) < 0.12) continue; // またたき
      const x = Math.floor(noise(i * 3 + 1) * columns) - left;
      put(x, Math.floor(noise(i * 3 + 2) * (HORIZON_Y - 4)), i % 4 === 0 ? "W" : "f");
    }
  }
  for (let y = 14; y <= 26; y += 1) {
    for (let x = 103; x <= 119; x += 1) {
      const inside = (x - 111) ** 2 + (y - 20) ** 2 <= 7.5 ** 2;
      const shaded = time === "night" && (x - 107) ** 2 + (y - 17) ** 2 <= 7.5 ** 2;
      if (inside && !shaded) put(x, y, "u");
    }
  }
  const drift = Math.floor(frame / 12);
  for (const [cx, cy] of CLOUDS) {
    const x = mod(cx + drift + left + 26, CLOUD_LOOP) - left - 26;
    CLOUD_ROWS.forEach(([dx, length], dy) => hline(x + dx, cy + dy, length, "c"));
  }

  // 波のきらめき
  const glints = Math.round(columns * 0.55);
  for (let i = 0; i < glints; i += 1) {
    const y = HORIZON_Y + 2 + Math.floor(noise(i * 5 + 11) * (ISLAND_HEIGHT - HORIZON_Y - 3));
    const sway = Math.floor((frame + i * 3) / 5) % 6;
    const x = Math.floor(noise(i * 5 + 12) * (columns + 12)) - left - 8 + (sway < 3 ? sway : 6 - sway);
    const bright = i % 5 === 0;
    hline(x, y, bright ? 3 + (i % 3) : 4 + Math.floor(noise(i * 5 + 13) * 7), bright ? "f" : "w");
  }

  drawSprite(ISLAND_BASE);
  drawWaterfall(put, frame);

  if (has("pineBack")) drawSprite(PINE_BACK);
  if (has("flag")) drawRows(FLAG_ROWS, 116, 44);
  for (const key of Object.keys(FLOWERS)) {
    // 家より後ろの花は家に隠れる
    if (has(key) && FLOWERS[key][1] < 60) drawRows(FLOWER_ROWS, FLOWERS[key][0] - 1, FLOWERS[key][1] - 1);
  }
  if (has("house")) {
    drawSprite(HOUSE);
    // 煙突のけむり
    for (let i = 0; i < 3; i += 1) {
      const rise = mod(Math.floor(frame / 3) + i * 5, 15);
      const size = rise > 11 ? 1 : 2;
      const x = 96 + [0, 1, 1, 0, -1][Math.floor(rise / 3)];
      for (let dy = 0; dy < size; dy += 1) hline(x, 25 - rise + dy, 2, "c");
    }
  }
  if (has("pineFront")) drawSprite(PINE_FRONT);
  for (const key of Object.keys(FRUITS)) {
    if (has(key)) drawRows(FRUIT_ROWS, FRUITS[key][0] - 1, FRUITS[key][1]);
  }
  for (const key of Object.keys(FLOWERS)) {
    if (has(key) && FLOWERS[key][1] >= 60) drawRows(FLOWER_ROWS, FLOWERS[key][0] - 1, FLOWERS[key][1] - 1);
  }
  if (has("lantern")) {
    drawRows(LANTERN_ROWS, 70, 81);
    drawRows(LANTERN_ROWS, 92, 61);
  }
  if (has("pier")) drawSprite(PIER);
  if (has("boat")) drawRows(BOAT_ROWS, 108, 103 + (Math.floor(frame / 8) % 2));

  drawShio(put, drawRows, { days, mood, frame, greetFrame });
  return cells;
}

type Put = (x: number, y: number, color: string) => void;

/** 滝の筋を下へ流し、滝つぼの泡を揺らす */
function drawWaterfall(put: Put, frame: number) {
  const top = 62;
  const bottom = 86;
  const streaks: readonly (readonly [number, number, string, number])[] = [
    [114, 0, "W", 5],
    [114, 13, "e", 4],
    [117, 4, "e", 5],
    [118, 9, "W", 6],
    [119, 17, "W", 4],
    [115, 19, "W", 4],
  ];
  // 元の絵の筋を消してから、同じ位置に動く筋を置く
  for (let y = top; y <= bottom; y += 1) {
    for (let x = 113; x <= 120; x += 1) put(x, y, x <= 115 ? "f" : "w");
  }
  const span = bottom - top + 1;
  for (const [x, offset, color, length] of streaks) {
    for (let i = 0; i < length; i += 1) put(x, top + mod(offset + frame + i, span), color);
  }
  const splash = Math.floor(frame / 3) % 2;
  for (let i = 0; i < 3; i += 1) put(110 + i * 6 + splash * 2, 89 + (i % 2), "W");
}

function drawShio(
  put: Put,
  drawRows: (rows: readonly string[], x: number, y: number) => void,
  state: Pick<IslandSceneOptions, "days" | "mood" | "frame" | "greetFrame">
) {
  const { days, mood, frame, greetFrame } = state;
  const [spotX, spotY] = SHIO_SPOTS[mod(days - 1, SHIO_SPOTS.length)];
  const shiver = mood === "cold" && frame % 4 === 1 ? 1 : 0;
  const x = SHIO_BODY.x + spotX + shiver;
  const y = SHIO_BODY.y + spotY;

  const greeting = greetFrame != null;
  const hop = greeting && greetFrame < 8 ? [1, 3, 4, 3, 1, 0, 1, 0][greetFrame] : 0;
  // 息をするように、葉と頭だけ1ドット持ち上がる
  const breath = !greeting && Math.floor(frame / 6) % 2 === 1 ? 1 : 0;

  // 影は地面に残す
  SHIO_BODY.rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx += 1) if (row[dx] === "s") put(x + dx, y + dy, "s");
  });
  const lastRow = SHIO_BODY.rows.length - 1;
  for (let dx = 3; dx < 16; dx += 1) put(x + dx, y + lastRow - 1, "s");
  SHIO_BODY.rows.forEach((row, dy) => {
    const lift = hop + (dy <= 9 ? breath : 0);
    for (let dx = 0; dx < row.length; dx += 1) {
      const color = row[dx];
      if (color === "." || color === "s") continue;
      put(x + dx, y + dy - lift, color);
      if (breath && dy === 9) put(x + dx, y + dy, color);
    }
  });

  // 目（`SHIO_BODY` の左から5つ目と12個目の縦2ドット）
  const eyeY = y + EYE_ROW - hop;
  const blink = frame % 31 === 20 || frame % 31 === 21;
  const closed = mood === "sleepy" || mood === "stuffy" || greeting || blink;
  if (closed) {
    for (const eyeX of [x + 4, x + 11]) {
      for (let dy = -1; dy <= 1; dy += 1) put(eyeX, eyeY + dy, "W");
      if (greeting) {
        put(eyeX - 1, eyeY + 1, "K");
        put(eyeX, eyeY, "K");
        put(eyeX + 1, eyeY + 1, "K");
      } else {
        for (let dx = -1; dx <= 1; dx += 1) put(eyeX + dx, eyeY + 1, "K");
      }
    }
  }

  if (greeting) {
    drawRows(HEART_ROWS, x + 6, y - 8 - Math.min(4, Math.floor(greetFrame / 3)));
    return;
  }
  const phase = Math.floor(frame / 5) % 4;
  if (mood === "hot") {
    put(x + 17, y + 6 + phase, "f");
    put(x + 17, y + 7 + phase, "f");
    put(x + 1, y + 8 + ((phase + 2) % 4), "f");
  } else if (mood === "cold") {
    put(x - 1, y + 12, "f");
    put(x + 18, y + 12, "f");
    put(x - 2, y + 14, "f");
    put(x + 19, y + 14, "f");
  } else if (mood === "stuffy") {
    for (let i = 0; i < 3; i += 1) put(x + 16 + i * 2, y + 4 - i - (phase % 2), "D");
  } else if (mood === "sleepy") {
    const zy = y + 1 - phase;
    drawRows(["WWW", "..W", ".W.", "WWW"], x + 17, zy);
  } else if (mood === "waiting") {
    if (phase > 0) put(x + 17, y + 5, "W");
    if (phase > 1) put(x + 19, y + 5, "W");
    if (phase > 2) put(x + 21, y + 5, "W");
  }
}

/** `SHIO_BODY` の中で目がある行（上から数えた位置） */
const EYE_ROW = SHIO_BODY.rows.findIndex((row) => row.includes("KWWWKWWWWWWKWWWK"));

/** 色番号の配列を、時間帯の色のRGBA（1マス1画素）へ変える */
export function paintIslandCells(
  cells: readonly string[],
  time: TimeOfDay
): Uint8ClampedArray<ArrayBuffer> {
  const index = TIME_INDEX[time];
  const colors = new Map<string, readonly [number, number, number]>();
  for (const [key, values] of Object.entries(PALETTE)) {
    const hex = Number.parseInt(values[index].slice(1), 16);
    colors.set(key, [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]);
  }
  const pixels = new Uint8ClampedArray(cells.length * 4);
  cells.forEach((cell, i) => {
    const [r, g, b] = colors.get(cell) ?? [0, 0, 0];
    pixels[i * 4] = r;
    pixels[i * 4 + 1] = g;
    pixels[i * 4 + 2] = b;
    pixels[i * 4 + 3] = 255;
  });
  return pixels;
}
