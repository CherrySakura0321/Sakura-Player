import { describe, expect, it } from "vitest";
import {
  buildHighlightPaletteVars,
  isSongHighlightColorPreset,
  isSongHighlightEffect,
  normalizeHighlightColor,
} from "./songHighlightEffect";

describe("高潮反馈特效与配色工具", () => {
  it("校验特效与配色枚举值", () => {
    expect(isSongHighlightEffect("none")).toBe(true);
    expect(isSongHighlightEffect("beat")).toBe(true);
    expect(isSongHighlightEffect("invalid")).toBe(false);

    expect(isSongHighlightColorPreset("theme")).toBe(true);
    expect(isSongHighlightColorPreset("custom")).toBe(true);
    expect(isSongHighlightColorPreset("unknown")).toBe(false);
  });

  it("规范化颜色并在无效输入时回退默认值", () => {
    expect(normalizeHighlightColor(" #FF5500 ", "#000000")).toBe("#ff5500");
    expect(normalizeHighlightColor("rgb(66, 133, 244)", "#000000")).toBe("#4285f4");
    expect(normalizeHighlightColor("not-a-color", "#4285f4")).toBe("#4285f4");
  });

  it("跟随主题在普通模式与封面模式下分别读取主色与封面色", () => {
    const regular = buildHighlightPaletteVars({
      preset: "theme",
      customPrimary: "#111111",
      customSecondary: "#222222",
      cover: false,
    });
    expect(regular["--hl-theme-base"]).toBe("rgb(var(--s-primary))");

    const cover = buildHighlightPaletteVars({
      preset: "theme",
      customPrimary: "#111111",
      customSecondary: "#222222",
      cover: true,
    });
    expect(cover["--hl-theme-base"]).toBe("rgb(var(--s-cover))");
  });

  it("预置色板与自定义双色生成闭合渐变，双色相同时保留纯色底色", () => {
    const spectrum = buildHighlightPaletteVars({
      preset: "spectrum",
      customPrimary: "#111111",
      customSecondary: "#222222",
      cover: true,
    });
    expect(spectrum["--hl-gradient"]).toContain("#4285f4 0%");
    expect(spectrum["--hl-gradient"]).toContain("#4285f4 100%");

    const dual = buildHighlightPaletteVars({
      preset: "custom",
      customPrimary: "#ff3366",
      customSecondary: "#33ccff",
    });
    expect(dual["--hl-base"]).toBe("linear-gradient(90deg, #ff3366, #33ccff)");
    expect(dual["--hl-gradient"]).toContain("#ff3366 0%");
    expect(dual["--hl-gradient"]).toContain("#33ccff 50%");
    expect(dual["--hl-gradient"]).toContain("#ff3366 100%");

    const solid = buildHighlightPaletteVars({
      preset: "custom",
      customPrimary: "#ff3366",
      customSecondary: "#FF3366",
    });
    expect(solid["--hl-base"]).toBe("#ff3366");
  });
});
