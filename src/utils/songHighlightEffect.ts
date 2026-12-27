import { colord } from "colord";
import type { SongHighlightColorPreset, SongHighlightEffect } from "@/types/settings";

/** 可用的高潮反馈特效列表 */
export const SONG_HIGHLIGHT_EFFECTS: readonly SongHighlightEffect[] = [
  "none",
  "flow",
  "shimmer",
  "neon",
  "wave",
  "beat",
] as const;

/** 可用的高潮配色方案列表 */
export const SONG_HIGHLIGHT_COLOR_PRESETS: readonly SongHighlightColorPreset[] = [
  "theme",
  "spectrum",
  "aurora",
  "sunset",
  "sakura",
  "cyber",
  "custom",
] as const;

/** 默认自定义主色与辅色 */
export const DEFAULT_HIGHLIGHT_PRIMARY_COLOR = "#4285f4";
export const DEFAULT_HIGHLIGHT_SECONDARY_COLOR = "#a142f4";

/** 预置多色色板定义 */
const HIGHLIGHT_PALETTES: Record<
  Exclude<SongHighlightColorPreset, "theme" | "custom">,
  readonly string[]
> = {
  spectrum: ["#4285f4", "#2ec4b6", "#34a853", "#fbbc05", "#ea4335", "#a142f4"],
  aurora: ["#22d3ee", "#34d399", "#6366f1"],
  sunset: ["#ff7b54", "#ffb26b", "#ff4d6d"],
  sakura: ["#ff79a8", "#ffc2d9", "#b388ff"],
  cyber: ["#00f5d4", "#7b2cbf", "#ff2a85"],
};

/** 配色输入参数 */
export interface HighlightColorOptions {
  /** 配色方案 */
  preset: SongHighlightColorPreset;
  /** 自定义主色 */
  customPrimary: string;
  /** 自定义辅色 */
  customSecondary: string;
  /** 是否处于全屏封面模式 */
  cover?: boolean;
}

/**
 * 校验高潮特效枚举值是否有效
 * @param value - 待校验值
 * @returns 是否为有效特效
 */
export const isSongHighlightEffect = (value: unknown): value is SongHighlightEffect =>
  typeof value === "string" && (SONG_HIGHLIGHT_EFFECTS as readonly string[]).includes(value);

/**
 * 校验高潮配色方案枚举值是否有效
 * @param value - 待校验值
 * @returns 是否为有效配色方案
 */
export const isSongHighlightColorPreset = (value: unknown): value is SongHighlightColorPreset =>
  typeof value === "string" && (SONG_HIGHLIGHT_COLOR_PRESETS as readonly string[]).includes(value);

/**
 * 规范化颜色字符串为标准 Hex，无效时回退默认值
 * @param color - 原始颜色字符串
 * @param fallback - 回退颜色
 * @returns 规范化后的 Hex 颜色
 */
export const normalizeHighlightColor = (color: string | undefined, fallback: string): string => {
  if (!color) return fallback;
  const parsed = colord(color.trim());
  return parsed.isValid() ? parsed.alpha(1).toHex() : fallback;
};

/**
 * 将色板节点展开为首尾闭合渐变，用于 200% 宽度无缝向右流动
 * @param stops - 色板颜色数组
 * @returns CSS linear-gradient 表达式
 */
const buildLoopGradient = (stops: readonly string[]): string => {
  if (stops.length >= 4) {
    const loop = [...stops, stops[0]];
    return `linear-gradient(90deg, ${loop
      .map((color, index) => `${color} ${Math.round((index / (loop.length - 1)) * 100)}%`)
      .join(", ")})`;
  }
  const loop =
    stops.length === 3
      ? [stops[0], stops[1], stops[2], stops[1], stops[0]]
      : [stops[0], stops[1] ?? stops[0], stops[0]];
  return `linear-gradient(90deg, ${loop
    .map((color, index) => `${color} ${Math.round((index / (loop.length - 1)) * 100)}%`)
    .join(", ")})`;
};

/**
 * 根据配色方案与自定义色生成高潮特效所需的 CSS 变量表
 * @param options - 配色配置与封面模式标记
 * @returns 供进度条与设置预览条复用的行内 CSS 变量对象
 */
export const buildHighlightPaletteVars = (
  options: HighlightColorOptions,
): Record<string, string> => {
  const { preset, customPrimary, customSecondary, cover = false } = options;

  if (preset === "theme") {
    const themeBase = cover ? "rgb(var(--s-cover))" : "rgb(var(--s-primary))";
    const themeMid = `color-mix(in oklab, ${themeBase} 74%, white)`;
    const themeDeep = `color-mix(in oklab, ${themeBase} 78%, black)`;
    return {
      "--hl-theme-base": themeBase,
      "--hl-base": `linear-gradient(90deg, ${themeDeep}, ${themeBase}, ${themeMid})`,
      "--hl-gradient": `linear-gradient(90deg, ${themeBase} 0%, ${themeMid} 35%, ${themeDeep} 68%, ${themeBase} 100%)`,
      "--hl-accent": themeBase,
    };
  }

  if (preset === "custom") {
    const primary = normalizeHighlightColor(customPrimary, DEFAULT_HIGHLIGHT_PRIMARY_COLOR);
    const secondary = normalizeHighlightColor(customSecondary, DEFAULT_HIGHLIGHT_SECONDARY_COLOR);
    const sameColor = primary.toLowerCase() === secondary.toLowerCase();
    const midHighlight = `color-mix(in oklab, ${primary} 72%, white)`;
    return {
      "--hl-base": sameColor ? primary : `linear-gradient(90deg, ${primary}, ${secondary})`,
      "--hl-gradient": sameColor
        ? `linear-gradient(90deg, ${primary} 0%, ${midHighlight} 50%, ${primary} 100%)`
        : buildLoopGradient([primary, secondary]),
      "--hl-accent": primary,
    };
  }

  const stops = HIGHLIGHT_PALETTES[preset];
  return {
    "--hl-base": `linear-gradient(90deg, ${stops.join(", ")})`,
    "--hl-gradient": buildLoopGradient(stops),
    "--hl-accent": stops[0],
  };
};
