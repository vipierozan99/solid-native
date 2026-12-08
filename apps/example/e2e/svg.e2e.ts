import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";
import { hex } from "./driver/image";

// SVG (SvgDemo.tsx, docs/svg.md): @vipierozan99/solid-native-svg's components draw with react-native-svg's
// native views, and a UI value in strokeDashoffset fills a ring on the UI thread. Checked by
// the colors drawn.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const RED = hex("#e53e3e");
const BLUE = hex("#3182ce");
const YELLOW = hex("#ecc94b");
const RING = hex("#2b6cb0");
const TRACK = hex("#e2e8f0");

test("shapes, a gradient and text draw", async () => {
  await app.open("svg");
  const shapes = await app.snapshot("svg-shapes");
  const area = shapes.width * shapes.height;
  // The left half is the red square (less the white path), the right half the blue circle (π/4 of its square).
  const left = shapes.crop(0, 0, shapes.width / 2, shapes.height);
  expect(left.count(RED)).toBeGreaterThan(0.7 * (area / 2));
  const right = shapes.crop(shapes.width / 2, 0, shapes.width / 2, shapes.height);
  expect(right.count(BLUE)).toBeGreaterThan(0.65 * (area / 2));

  const gradient = await app.snapshot("svg-gradient");
  const y = Math.floor(gradient.height / 2);
  const [r0, g0, b0] = gradient.pixel(2, y);
  const [r1, g1, b1] = gradient.pixel(gradient.width - 3, y);
  expect(g0).toBeGreaterThan(r0 + 60); // green at the start
  expect(b1).toBeGreaterThan(g1 + 60); // purple at the end
  expect(r1).toBeGreaterThan(g1 + 30);
  expect(b0).toBeLessThan(b1);

  const text = await app.snapshot("svg-text");
  expect(text.count(hex("#dd6b20"))).toBeGreaterThan(200); // the orange span
  expect(text.count(hex("#2d3748"))).toBeGreaterThan(200);
});

test("a prop change redraws the shape", async () => {
  await app.open("svg");
  expect((await app.snapshot("svg-shapes")).count(YELLOW)).toBe(0);
  await app.tap("svg-star");
  expect((await app.snapshot("svg-shapes")).count(YELLOW)).toBeGreaterThan(100);
});

test("a UI value in strokeDashoffset fills the ring", async () => {
  await app.open("svg");
  const quarter = await app.snapshot("svg-ring");
  const atQuarter = quarter.count(RING);
  expect(atQuarter).toBeGreaterThan(0);
  expect(quarter.count(TRACK)).toBeGreaterThan(2 * atQuarter);

  await app.tap("svg-full");
  const full = await app.snapshot("svg-ring");
  expect(full.count(RING)).toBeGreaterThan(3.5 * atQuarter);
  expect(full.count(TRACK)).toBeLessThan(atQuarter / 10);

  await app.tap("svg-empty");
  expect((await app.snapshot("svg-ring")).count(RING)).toBeLessThan(atQuarter / 10);
});

test("UI values move a shape, change its fill and rotate a group", async () => {
  await app.open("svg");
  await app.tap("svg-empty");
  await app.reveal("svg-spin");
  const GREEN = hex("#38a169");
  const PURPLE = hex("#805ad5");
  const ORANGE = hex("#dd6b20");
  let motion = await app.snapshot("svg-motion");
  const left = (m: typeof motion) => m.crop(0, 0, m.width / 3, m.height);
  const right = (m: typeof motion) => m.crop((m.width * 2) / 3, 0, m.width / 3, m.height);
  expect(left(motion).count(GREEN)).toBeGreaterThan(500);
  expect(right(motion).count(PURPLE)).toBe(0);
  let spin = await app.snapshot("svg-spin");
  // A point inside the square's corner: covered when square, not when turned 45°.
  const corner = (m: typeof spin) => {
    const [r, g, b] = m.pixel(m.width * (13 / 60), m.height * (13 / 60));
    return Math.abs(r - 0xdd) + Math.abs(g - 0x6b) + Math.abs(b - 0x20) < 30;
  };
  expect(corner(spin)).toBe(true);

  await app.tap("svg-full");
  await app.waitFor("svg-target", (n) => n.text === "target 100%");
  await new Promise((r) => setTimeout(r, 600));
  motion = await app.snapshot("svg-motion");
  expect(left(motion).count(GREEN)).toBe(0);
  expect(right(motion).count(PURPLE)).toBeGreaterThan(500);
  spin = await app.snapshot("svg-spin");
  expect(spin.count(ORANGE)).toBeGreaterThan(500);
  expect(corner(spin)).toBe(false);
});

test("a shape with onPress takes taps on it, not around it", async () => {
  await app.open("svg");
  const area = await app.reveal("svg-tap");
  const [x, y, w, h] = area.rect!;
  // A corner: inside the Svg, outside the circle (r = 30 around the center of 100 × 100).
  await app.tapAt(x + 5, y + 5);
  expect((await app.query("svg-taps")).text).toBe("taps 0");
  await app.tapAt(x + w / 2, y + h / 2);
  expect((await app.waitFor("svg-taps", (n) => n.text === "taps 1")).text).toBe("taps 1");
  // The press re-colored the circle.
  expect((await app.snapshot("svg-tap")).count(hex("#dd6b20"))).toBeGreaterThan(1000);
});

test("patterns, markers and symbols draw", async () => {
  await app.open("svg");
  await app.reveal("svg-defs");
  const image = await app.snapshot("svg-defs");
  const third = image.width / 5;
  // The pattern: blue stripes with gaps between them, in the first 60 of 300.
  const pattern = image.crop(0, 0, third, image.height);
  const blue = pattern.count(hex("#2b6cb0"));
  expect(blue).toBeGreaterThan(0.3 * pattern.width * pattern.height);
  expect(blue).toBeLessThan(0.7 * pattern.width * pattern.height);
  // The marker: a red arrowhead at the line's end.
  expect(image.count(hex("#e53e3e"))).toBeGreaterThan(100);
  // The symbol, used twice: two green dots.
  const right = image.crop(image.width * (2 / 3), 0, image.width / 3, image.height);
  expect(right.count(hex("#38a169"))).toBeGreaterThan(0.4 * right.width * right.height);
});

test("filters blur and shadow", async () => {
  await app.open("svg");
  await app.reveal("svg-filters");
  const image = await app.snapshot("svg-filters");
  const left = image.crop(0, 0, image.width / 2, image.height);
  const solidRed = left.count(hex("#e53e3e"), 8);
  const anyRed = left.count(hex("#e53e3e"), 120);
  // Blurred: a band of in-between colors around the red.
  expect(anyRed - solidRed).toBeGreaterThan(500);
  // The shadow: the dark color, offset from the yellow square.
  const right = image.crop(image.width / 2, 0, image.width / 2, image.height);
  expect(right.count(hex("#ecc94b"))).toBeGreaterThan(1000);
  expect(right.count(hex("#2d3748"))).toBeGreaterThan(300);
});

test("an image, text on a path, and markup from a string and a URI draw", async () => {
  await app.open("svg");
  await app.reveal("svg-image");
  const image = await app.snapshot("svg-image");
  expect(image.count(hex("#dd6b20"))).toBeGreaterThan(0.8 * (image.width / 5) * (image.height * 0.75));
  expect(image.count(hex("#2d3748"))).toBeGreaterThan(200);
  await app.reveal("svg-uri");
  expect((await app.snapshot("svg-xml")).count(hex("#805ad5"))).toBeGreaterThan(500);
  const uri = await app.waitFor("svg-uri");
  expect(uri.rect).toBeTruthy();
  expect((await app.snapshot("svg-uri")).count(hex("#38a169"))).toBeGreaterThan(0.9 * 60 * 60);
});
