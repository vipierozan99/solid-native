import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { compare, decodePng, encodePng, type Image } from "./image";

const E2E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Stored images, checked in. */
export const IMAGES = path.join(E2E, "images");
/** A run's actual images and diffs, for mismatches. Not checked in. */
export const OUTPUT = path.join(E2E, ".output");

export interface ImageOptions {
  /** A pixel counts as different when a channel differs by more than this (0 to 255). Default 16. */
  threshold?: number;
  /** The share of pixels that may differ. Default 0.002 (antialiasing at edges). */
  maxRatio?: number;
}

/**
 * Compares `image` with the stored image `name` (images/<name>.png). With none stored, or with
 * `E2E_UPDATE_IMAGES=1`, stores it and passes. On a mismatch, writes the actual image and a diff
 * (differing pixels in red) to .output/ and fails, naming them.
 */
export function expectImage(image: Image, name: string, { threshold = 16, maxRatio = 0.002 }: ImageOptions = {}): void {
  const stored = path.join(IMAGES, `${name}.png`);
  if (process.env.E2E_UPDATE_IMAGES === "1" || !fs.existsSync(stored)) {
    fs.mkdirSync(path.dirname(stored), { recursive: true });
    fs.writeFileSync(stored, encodePng(image));
    console.warn(`Stored ${path.relative(process.cwd(), stored)} (${image.width}x${image.height}): check it in if it looks right.`);
    return;
  }
  const expected = decodePng(fs.readFileSync(stored));
  const sameSize = expected.width === image.width && expected.height === image.height;
  const result = sameSize ? compare(image, expected, threshold) : undefined;
  if (result && result.ratio <= maxRatio) return;
  const actualFile = path.join(OUTPUT, `${name}.actual.png`);
  fs.mkdirSync(path.dirname(actualFile), { recursive: true });
  fs.writeFileSync(actualFile, encodePng(image));
  let message = `Image "${name}" differs from ${path.relative(process.cwd(), stored)}: `;
  if (result) {
    const diffFile = path.join(OUTPUT, `${name}.diff.png`);
    fs.writeFileSync(diffFile, encodePng(result.diff));
    message += `${result.mismatched} pixels (${(result.ratio * 100).toFixed(2)}%, over ${(maxRatio * 100).toFixed(2)}%). Diff: ${path.relative(process.cwd(), diffFile)}.`;
  } else {
    message += `${image.width}x${image.height}, stored ${expected.width}x${expected.height}.`;
  }
  message += ` Actual: ${path.relative(process.cwd(), actualFile)}. Run with E2E_UPDATE_IMAGES=1 to store it if it's right.`;
  expect.fail(message);
}
