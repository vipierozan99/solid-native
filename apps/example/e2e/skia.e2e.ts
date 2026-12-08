import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";
import { hex, type Image } from "./driver/image";

// Skia (SkiaDemo.tsx, docs/skia.md): @vipierozan99/solid-native-skia draws on react-native-skia's native view,
// recorded with its recorder; UI values in props animate the drawing from the UI thread. Checked
// by the colors drawn.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How many pixels differ between two same-sized images. */
function changed(a: Image, b: Image): number {
  let n = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const [r1, g1, b1] = a.pixel(x, y);
      const [r2, g2, b2] = b.pixel(x, y);
      if (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2) > 30) n++;
    }
  }
  return n;
}

test("shapes, a gradient, effects and text draw", async () => {
  await app.open("skia");
  const shapes = await app.snapshot("skia-shapes");
  // The gradient: green at its left end, purple at its right (the rect is the left 120 of 200).
  const y = Math.floor(shapes.height / 2);
  const [r0, g0] = shapes.pixel(shapes.width * 0.02, y);
  const [r1, g1, b1] = shapes.pixel(shapes.width * 0.57, y);
  expect(g0).toBeGreaterThan(r0 + 60);
  expect(b1).toBeGreaterThan(g1 + 60);
  expect(r1).toBeGreaterThan(g1 + 20);
  const right = shapes.crop(shapes.width * 0.6, 0, shapes.width * 0.4, shapes.height);
  expect(right.count(hex("#3182ce"))).toBeGreaterThan(0.6 * right.width * right.height);

  const effects = await app.snapshot("skia-effects");
  const left = effects.crop(0, 0, effects.width / 2, effects.height);
  // Blurred: a band of in-between reds around the solid ones.
  expect(left.count(hex("#e53e3e"), 120) - left.count(hex("#e53e3e"), 8)).toBeGreaterThan(500);
  const shadowed = effects.crop(effects.width / 2, 0, effects.width / 2, effects.height);
  expect(shadowed.count(hex("#ecc94b"))).toBeGreaterThan(1000);
  expect(shadowed.count(hex("#2d3748"))).toBeGreaterThan(300);

  expect((await app.snapshot("skia-text")).count(hex("#2d3748"))).toBeGreaterThan(200);
});

test("a JS signal in a prop records the drawing again", async () => {
  await app.open("skia");
  const area = (image: Image) => image.width * image.height;
  let toggle = await app.snapshot("skia-toggle");
  expect(toggle.count(hex("#2b6cb0"))).toBeGreaterThan(0.9 * area(toggle));
  await app.tap("skia-warm");
  toggle = await app.snapshot("skia-toggle");
  expect(toggle.count(hex("#dd6b20"))).toBeGreaterThan(0.9 * area(toggle));
});

test("UI values move the dot and morph the path from the UI thread, also while JS is blocked", async () => {
  await app.open("skia");
  await app.reveal("skia-block");
  const orbitRect = app.toPixels((await app.query("skia-orbit")).rect!);
  const morphRect = app.toPixels((await app.query("skia-morph")).rect!);
  const shot = async () => {
    const screen = await app.screenshot();
    return { orbit: screen.crop(...orbitRect), morph: screen.crop(...morphRect) };
  };

  const still = await shot();
  // At rest (t = 0): the dot at the right, red; the square.
  expect(still.orbit.count(hex("#e53e3e"), 40)).toBeGreaterThan(200);
  const square = still.morph.count(hex("#38a169"));
  expect(square).toBeGreaterThan(0.3 * still.morph.width * still.morph.height);

  // A repeating animation never lets the app go idle.
  await app.tap("skia-spin", { ignore: ["animations"] });
  const a = await shot();
  await sleep(230);
  const b = await shot();
  expect(changed(a.orbit, b.orbit)).toBeGreaterThan(200);
  expect(changed(a.morph, b.morph)).toBeGreaterThan(200);

  // JS blocks from 300 ms after the tap, for 2 s: only the UI thread can move them then.
  await app.tap("skia-block", { wait: false });
  await sleep(700);
  const c = await shot();
  await sleep(330);
  const d = await shot();
  expect(changed(c.orbit, d.orbit)).toBeGreaterThan(200);
  expect(changed(c.morph, d.morph)).toBeGreaterThan(200);

  await sleep(1800);
  await app.tap("skia-stop");
});
