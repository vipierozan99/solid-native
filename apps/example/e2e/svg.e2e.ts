import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";
import { hex } from "./driver/image";

// SVG (SvgDemo.tsx, docs/svg.md): @solid-native/svg's components draw with react-native-svg's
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
