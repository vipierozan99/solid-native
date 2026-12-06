import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { compare, decodePng, encodePng, hex, Image } from "../e2e/driver/image";

// The end-to-end driver's PNG codec and comparison (apps/example/e2e/driver/image.ts).

function sample(): Image {
  const image = Image.blank(5, 4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) image.set(x, y, [x * 50, y * 60, (x + y) * 20, 255 - x]);
  return image;
}

/** A PNG whose rows use `filter`, as screencap's encoder may. */
function filtered(image: Image, filter: number): Buffer {
  const stride = image.width * 4;
  const raw = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) {
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const v = image.data[y * stride + x]!;
      const a = x >= 4 ? image.data[y * stride + x - 4]! : 0;
      const b = y > 0 ? image.data[(y - 1) * stride + x]! : 0;
      const c = y > 0 && x >= 4 ? image.data[(y - 1) * stride + x - 4]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter]!;
      raw[y * (stride + 1) + 1 + x] = (v - predicted) & 255;
    }
  }
  const png = encodePng(image);
  // Swap the IDAT for one with these rows: the chunk after the 8-byte signature and 25-byte IHDR.
  const idat = zlib.deflateSync(raw);
  const start = 8 + 25;
  const end = start + 12 + png.readUInt32BE(start);
  const chunk = Buffer.alloc(12 + idat.length);
  chunk.writeUInt32BE(idat.length, 0);
  chunk.write("IDAT", 4, "latin1");
  idat.copy(chunk, 8);
  return Buffer.concat([png.subarray(0, start), chunk, png.subarray(end)]);
}

describe("e2e images", () => {
  it("decodes what it encodes", () => {
    const image = sample();
    expect(decodePng(encodePng(image))).toEqual(image);
  });

  it("undoes each PNG filter", () => {
    for (const filter of [1, 2, 3, 4]) expect(decodePng(filtered(sample(), filter)).data).toEqual(sample().data);
  });

  it("counts pixels near a color, and finds their bounds", () => {
    const image = Image.blank(10, 10);
    for (let y = 2; y < 5; y++) for (let x = 3; x < 7; x++) image.set(x, y, hex("#dd6b20"));
    expect(image.count(hex("#e06d22"))).toBe(12);
    expect(image.boundsOf(hex("#dd6b20"))).toEqual({ x: 3, y: 2, width: 4, height: 3 });
    expect(image.crop(3, 2, 4, 3).count(hex("#dd6b20"))).toBe(12);
  });

  it("compares with a threshold, and marks what differs", () => {
    const a = sample();
    const b = sample();
    b.set(0, 0, [10, 0, 0, 255]); // within 16 of [0, 0, 0, 255]
    b.set(1, 1, [255, 255, 255, 255]);
    const result = compare(a, b);
    expect(result.mismatched).toBe(1);
    expect(result.diff.pixel(1, 1)).toEqual([255, 0, 0, 255]);
  });
});
