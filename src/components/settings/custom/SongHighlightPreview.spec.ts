import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, disposePinia, getActivePinia, setActivePinia } from "pinia";
import { createI18n } from "vue-i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerState } from "@shared/types/player";
import type { SongHighlightColorPreset, SongHighlightEffect } from "@/types/settings";
import zhCN from "@/i18n/locales/zh-CN.json";

const state = vi.hoisted(() => ({
  status: {
    state: "paused" as PlayerState,
    isPlaying: false,
  },
  settings: {
    reducedMotion: false,
    player: {
      songHighlightEffect: "flow" as SongHighlightEffect,
      songHighlightColorPreset: "aurora" as SongHighlightColorPreset,
      songHighlightCustomColor: "#4285f4",
      songHighlightCustomSecondaryColor: "#a142f4",
    },
  },
  acquireFft: vi.fn(),
  releaseFft: vi.fn(),
  getFftFrame: vi.fn<() => readonly [number[], number[]]>(() => [[], []]),
  getBassPulse: vi.fn(() => 0.4),
}));

vi.mock("@/stores/status", async () => {
  const { computed, reactive } = await import("vue");
  const status = reactive({
    state: "paused" as PlayerState,
    isPlaying: computed(() => status.state === "playing"),
  });
  Object.assign(state, { mockStatus: status });
  return { useStatusStore: () => status };
});
vi.mock("@/stores/settings", async () => {
  const { reactive } = await import("vue");
  return { useSettingsStore: () => reactive(state.settings) };
});
vi.mock("@/services/fftCapture", () => ({
  acquireFft: state.acquireFft,
  releaseFft: state.releaseFft,
}));
vi.mock("@/services/playback", () => ({
  getFftFrame: state.getFftFrame,
}));
vi.mock("@/services/audioFeatures", () => ({
  getBassPulse: state.getBassPulse,
}));

import { useSettingsStore } from "@/stores/settings";
import { useStatusStore } from "@/stores/status";
import SongHighlightPreview from "./SongHighlightPreview.vue";

const wrappers: VueWrapper[] = [];

/**
 * 挂载设置页高潮特效实时预览组件
 * @returns 已挂载的组件包装器
 */
const mountPreview = () => {
  const wrapper = mount(SongHighlightPreview, {
    global: {
      plugins: [createI18n({ legacy: false, locale: "zh-CN", messages: { "zh-CN": zhCN } })],
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};

beforeEach(() => {
  setActivePinia(createPinia());
  const settings = useSettingsStore();
  state.settings.reducedMotion = false;
  Object.assign(settings.player, {
    songHighlightEffect: "flow",
    songHighlightColorPreset: "aurora",
    songHighlightCustomColor: "#4285f4",
    songHighlightCustomSecondaryColor: "#a142f4",
  });
  useStatusStore().state = "paused";
  state.acquireFft.mockReset();
  state.releaseFft.mockReset();
});

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  const pinia = getActivePinia();
  if (pinia) disposePinia(pinia);
});

describe("设置页高潮特效实时预览", () => {
  it("同步渲染常规细条与全屏胶囊两种预览，并在律动脉冲播放时正确管理 FFT 订阅", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    const effects = wrapper.findAll("[data-highlight-effect]");
    expect(effects).toHaveLength(2);
    expect(effects[0].attributes("data-highlight-effect")).toBe("flow");
    expect(effects[1].classes()).toContain("player-progress-effect--capsule");
    expect(state.acquireFft).not.toHaveBeenCalled();

    // 切换为律动脉冲：未播放时不订阅真实 FFT，播放后才订阅，切走或卸载时释放
    useSettingsStore().player.songHighlightEffect = "beat";
    await flushPromises();
    expect(state.acquireFft).not.toHaveBeenCalled();

    useStatusStore().state = "playing";
    await flushPromises();
    expect(state.acquireFft).toHaveBeenCalledTimes(1);

    useSettingsStore().player.songHighlightEffect = "shimmer";
    await flushPromises();
    expect(state.releaseFft).toHaveBeenCalledTimes(1);
  });
});
