import { OBSERVE } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowDiagnostics, render } from "@solid-native/testing";
import { devWarn } from "../src/diagnostics";

afterEach(() => vi.restoreAllMocks());

function Inner() {
  devWarn("SN_INVALID_COLOR", "Not a color.", { key: "nope" });
  return null;
}

function Outer() {
  return <Inner />;
}

describe("devWarn", () => {
  it("reports on OBSERVE.diagnostics and the console, with the component path and a docs link", () => {
    allowDiagnostics("SN_INVALID_COLOR");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    render(() => <Outer />);
    const events = capture.stop();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ code: "SN_INVALID_COLOR", severity: "warn", message: "[SN_INVALID_COLOR] Not a color." });
    expect(events[0]!.ownerPath).toEqual(expect.arrayContaining(["<Outer>", "<Inner>"]));
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0]![0]);
    expect(text).toMatch(/^\[SN_INVALID_COLOR\] Not a color\.\n {2}in .*<Outer> › <Inner>/);
    // The JSX of <Inner />, from the babel preset's source names.
    expect(events[0]!.loc).toBe("packages/renderer/test/diagnostics.test.tsx:14:10");
    expect(text).toContain("\n  at packages/renderer/test/diagnostics.test.tsx:14:10");
    expect(text).toContain("guide/diagnostics/#sn_invalid_color");
  });

  it("warns once per code and key; the docs link only the first time for a code", () => {
    allowDiagnostics("SN_INVALID_COLOR");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    devWarn("SN_INVALID_COLOR", "a", { key: "a" });
    devWarn("SN_INVALID_COLOR", "a", { key: "a" });
    devWarn("SN_INVALID_COLOR", "b", { key: "b" });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]![0])).toContain("guide/diagnostics/");
    expect(String(warn.mock.calls[1]![0])).not.toContain("guide/diagnostics/");
  });

  it("keeps advisory ones off the console", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    devWarn("SN_SMALL_TOUCH_TARGET", "Small.", { severity: "info" });
    expect(capture.stop()).toMatchObject([{ code: "SN_SMALL_TOUCH_TARGET", severity: "info" }]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("dev overlay warnings", () => {
  it("keep one entry for the same warning from the same place", async () => {
    const { clearDevErrors, devErrors, reportDevWarning } = await import("../src/dev-errors");
    const warning = { code: "STRICT_READ_UNTRACKED", message: "read", ownerPath: ["<App>"], loc: "src/App.tsx:1:1" };
    reportDevWarning(warning);
    reportDevWarning({ ...warning });
    reportDevWarning({ ...warning, loc: "src/App.tsx:2:1" });
    expect(devErrors().filter((e) => e.kind === "warning")).toHaveLength(2);
    clearDevErrors();
  });
});
