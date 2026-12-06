import zlib from "node:zlib";

/**
 * RGBA images for screenshots: a PNG codec for what `screencap -p` writes (8-bit, not
 * interlaced, RGB or RGBA), comparison with a tolerance, and a diff image. No dependency.
 */

export type Color = [r: number, g: number, b: number, a: number];

export class Image {
  constructor(
    readonly width: number,
    readonly height: number,
    /** RGBA, row by row. */
    readonly data: Uint8Array,
  ) {}

  static blank(width: number, height: number): Image {
    return new Image(width, height, new Uint8Array(width * height * 4));
  }

  pixel(x: number, y: number): Color {
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!, this.data[i + 3]!];
  }

  set(x: number, y: number, [r, g, b, a]: Color): void {
    const i = (y * this.width + x) * 4;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = a;
  }

  /** The part at (x, y), `width` by `height` pixels, clipped to the image. */
  crop(x: number, y: number, width: number, height: number): Image {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const w = Math.min(this.width, Math.round(x + width)) - x0;
    const h = Math.min(this.height, Math.round(y + height)) - y0;
    const out = Image.blank(Math.max(0, w), Math.max(0, h));
    for (let row = 0; row < out.height; row++) {
      const from = ((y0 + row) * this.width + x0) * 4;
      out.data.set(this.data.subarray(from, from + out.width * 4), row * out.width * 4);
    }
    return out;
  }

  /** How many pixels match `color` within `tolerance` per channel (alpha ignored). */
  count(color: Color, tolerance = 24): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i += 4) {
      if (near(this.data, i, color, tolerance)) n++;
    }
    return n;
  }

  /** The bounding box of the pixels that match `color`, or null if none do. */
  boundsOf(color: Color, tolerance = 24): { x: number; y: number; width: number; height: number } | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (!near(this.data, (y * this.width + x) * 4, color, tolerance)) continue;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  }
}

function near(data: Uint8Array, i: number, [r, g, b]: Color, tolerance: number): boolean {
  return Math.abs(data[i]! - r) <= tolerance && Math.abs(data[i + 1]! - g) <= tolerance && Math.abs(data[i + 2]! - b) <= tolerance;
}

/** `#rrggbb` as a Color. */
export function hex(color: string): Color {
  const n = parseInt(color.replace(/^#/, ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

export interface Comparison {
  /** Pixels whose largest channel difference is over the threshold. */
  mismatched: number;
  /** `mismatched` over the pixel count. */
  ratio: number;
  /** The expected image, dimmed, with mismatched pixels in red. */
  diff: Image;
}

/** Compares two images of the same size, pixel by pixel. */
export function compare(actual: Image, expected: Image, threshold = 16): Comparison {
  if (actual.width !== expected.width || actual.height !== expected.height) {
    throw new Error(`Sizes differ: ${actual.width}x${actual.height}, expected ${expected.width}x${expected.height}.`);
  }
  const diff = Image.blank(actual.width, actual.height);
  let mismatched = 0;
  for (let i = 0; i < actual.data.length; i += 4) {
    let delta = 0;
    for (let c = 0; c < 4; c++) delta = Math.max(delta, Math.abs(actual.data[i + c]! - expected.data[i + c]!));
    const off = delta > threshold;
    if (off) mismatched++;
    const gray = Math.round((expected.data[i]! + expected.data[i + 1]! + expected.data[i + 2]!) / 3 / 3 + 170);
    diff.data.set(off ? [255, 0, 0, 255] : [gray, gray, gray, 255], i);
  }
  return { mismatched, ratio: mismatched / (actual.width * actual.height), diff };
}

// --- PNG ---

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function decodePng(png: Buffer): Image {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("Not a PNG.");
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const colorType = body[9];
      const interlace = body[12];
      if (depth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`Unsupported PNG: depth ${depth}, color type ${colorType}, interlace ${interlace}.`);
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = rows.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : undefined;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels]! : 0;
      const b = prev ? prev[x]! : 0;
      const c = prev && x >= channels ? prev[x - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[x] = (line[x]! + predicted) & 255;
    }
  }
  if (channels === 4) return new Image(width, height, rows);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < rows.length; i += 3, j += 4) {
    rgba[j] = rows[i]!;
    rgba[j + 1] = rows[i + 1]!;
    rgba[j + 2] = rows[i + 2]!;
    rgba[j + 3] = 255;
  }
  return new Image(width, height, rgba);
}

export function encodePng(image: Image): Buffer {
  const stride = image.width * 4;
  const raw = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) {
    raw[y * (stride + 1)] = 0; // no filter
    raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, not interlaced
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function chunk(type: string, body: Buffer): Buffer {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
