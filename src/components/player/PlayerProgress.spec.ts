import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, disposePinia, getActivePinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerState, Track } from "@shared/types/player";
import type { SongHighlightResponse } from "@shared/types/songHighlight";
import type { SongHighlightColorPreset, SongHighlightEffect } from "@/types/settings";

const state = vi.hoisted(() => ({
  media: { track: null as Track | null },
  status: {
    state: "playing" as PlayerState,
    position: 0,
    duration: 200000,
    trackLoading: false,
    transitioning: false,
    isPlayerExpanded: false,
  },
  settings: {
    reducedMotion: false,
    player: {
      showSongHighlight: true,
      showSongHighlightMarks: true,
      songHighlightEffect: "none" as SongHighlightEffect,
      songHighlightColorPreset: "theme" as SongHighlightColorPreset,
      songHighlightCustomColor: "#4285f4",
      songHighlightCustomSecondaryColor: "#a142f4",
      showProgressTooltip: true,
    },
  },
  fetch: vi.fn(),
  seek: vi.fn(),
  acquireFft: vi.fn(),
  releaseFft: vi.fn(),
  getFftFrame: vi.fn<() => readonly [number[], number[]]>(() => [[], []]),
  getBassPulse: vi.fn(() => 0.5),
}));

vi.mock("@/stores/media", async () => {
  const { shallowReactive } = await import("vue");
  return { useMediaStore: () => shallowReactive(state.media) };
});
vi.mock("@/stores/status", async () => {
  const { shallowReactive } = await import("vue");
  return { useStatusStore: () => shallowReactive(state.status) };
});
vi.mock("@/stores/settings", async () => {
  const { reactive } = await import("vue");
  return { useSettingsStore: () => reactive(state.settings) };
});
vi.mock("@/core/player", () => ({ seek: state.seek }));
vi.mock("@/composables/useProgressLyric", () => ({
  useProgressLyric: () => ({ formatTooltip: String, snapToNearestLyric: (v: number) => v }),
}));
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

import { useMediaStore } from "@/stores/media";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import PlayerProgress from "./PlayerProgress.vue";
import SSlider from "@/components/ui/SSlider.vue";

const track: Track = {
  id: "186016",
  source: "netease",
  title: "晴天",
  artists: [{ name: "周杰伦" }],
  duration: 200000,
};

const wrappers: VueWrapper[] = [];

/**
 * 挂载带有真实 SSlider 的进度条组件以验证高潮标记、反馈特效与悬停展开行为
 * @param props - 传递给 PlayerProgress 的主题与尺寸属性
 * @returns 已挂载的组件包装器
 */
const mountProgress = (props: Record<string, unknown> = {}) => {
  const wrapper = mount(PlayerProgress, {
    props,
    global: {
      components: { SSlider },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};

beforeEach(() => {
  setActivePinia(createPinia());
  useMediaStore().track = { ...track };
  Object.assign(useStatusStore(), {
    state: "playing",
    position: 0,
    duration: 200000,
    trackLoading: false,
    transitioning: false,
    isPlayerExpanded: false,
  });
  const settings = useSettingsStore();
  state.settings.reducedMotion = false;
  Object.assign(settings.player, {
    showSongHighlight: true,
    showSongHighlightMarks: true,
    songHighlightEffect: "none",
    songHighlightColorPreset: "theme",
    songHighlightCustomColor: "#4285f4",
    songHighlightCustomSecondaryColor: "#a142f4",
    showProgressTooltip: true,
  });
  state.fetch.mockReset().mockResolvedValue({
    ok: true,
    sources: [{ platform: "netease", status: "available" }],
    data: {
      segments: [
        {
          platform: "kugou",
          kind: "climax",
          platformId: "kg-1",
          confidence: "metadata",
          startMs: 60000,
          endMs: 100000,
        },
        {
          platform: "netease",
          kind: "chorus",
          platformId: "186016",
          confidence: "exact-id",
          startMs: 60400,
          endMs: 100500,
        },
        {
          platform: "netease",
          kind: "chorus",
          platformId: "186016",
          confidence: "exact-id",
          startMs: 140000,
          endMs: 180000,
        },
      ],
    },
  } satisfies SongHighlightResponse);
  state.seek.mockReset().mockResolvedValue(undefined);
  state.acquireFft.mockReset();
  state.releaseFft.mockReset();
  state.getFftFrame.mockReset().mockReturnValue([[], []]);
  state.getBassPulse.mockReset().mockReturnValue(0.5);
  Object.assign(window, { api: { apis: { getSongHighlight: state.fetch } } });
});

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  const pinia = getActivePinia();
  if (pinia) disposePinia(pinia);
});

describe("进度条高潮标记与可配置反馈特效", () => {
  it("点击进度条不拖动时仅在松手后提交一次跳转", async () => {
    const wrapper = mountProgress();
    const hitbox = wrapper.get(".s-slider-hitbox");
    Object.assign(hitbox.element, { setPointerCapture: vi.fn() });
    vi.spyOn(hitbox.element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 12));
    await hitbox.trigger("pointerdown", { pointerId: 1, clientX: 90 });
    expect(state.seek).not.toHaveBeenCalled();
    await hitbox.trigger("pointerup", { pointerId: 1, clientX: 90 });
    expect(state.seek).toHaveBeenCalledExactlyOnceWith(90000);
  });

  it("默认仅绘制不超出轨道的白色黑边起点细线，不启用高潮特效", async () => {
    useStatusStore().position = 80000;
    const wrapper = mountProgress();
    await flushPromises();

    const marksTrack = wrapper.get("[data-highlight-marks-track]");
    expect(marksTrack.attributes("style")).toContain("height: 3px");
    const marks = wrapper.findAll("[data-highlight-mark]");
    expect(marks).toHaveLength(2);
    expect(marks[0].attributes("title")).toBeUndefined();
    expect(marks[0].attributes("style")).toContain("left: 30%");
    expect(marks[1].attributes("style")).toContain("left: 70%");
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);
    expect(wrapper.findAll("[data-highlight-glow]")).toHaveLength(0);
  });

  it("开启特效后高潮期间从最右侧已过标记起渲染反馈，结束后恢复，拖拽时实时跟上", async () => {
    useSettingsStore().player.songHighlightEffect = "flow";
    useSettingsStore().player.songHighlightColorPreset = "spectrum";
    const wrapper = mountProgress();
    await flushPromises();

    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);

    // 第一段高潮内
    useStatusStore().position = 80000;
    await flushPromises();
    let pulses = wrapper.findAll("[data-highlight-pulse]");
    expect(pulses).toHaveLength(1);
    expect(wrapper.get(".s-slider").attributes("style")).toContain("--s-slider-progress: 40%");
    expect(pulses[0].attributes("style")).toContain("30.0000%");

    // 离开第一段高潮后恢复普通进度条
    useStatusStore().position = 120000;
    await flushPromises();
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);

    // 进入第二段高潮后以第二段起点（最右侧已过标记）为起点显示单条连贯反馈
    useStatusStore().position = 160000;
    await flushPromises();
    pulses = wrapper.findAll("[data-highlight-pulse]");
    expect(pulses).toHaveLength(1);
    expect(wrapper.get(".s-slider").attributes("style")).toContain("--s-slider-progress: 80%");
    expect(pulses[0].attributes("style")).toContain("70.0000%");

    // 越过第二段结束时间后恢复普通进度条
    useStatusStore().position = 185000;
    await flushPromises();
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);

    // 手动拖拽进出高潮时实时同步特效，无需等到松手提交
    const hitbox = wrapper.get(".s-slider-hitbox");
    Object.assign(hitbox.element, { setPointerCapture: vi.fn() });
    vi.spyOn(hitbox.element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 12));
    await hitbox.trigger("pointerdown", { pointerId: 1, clientX: 90 });
    expect(wrapper.get(".s-slider").attributes("style")).toContain("--s-slider-progress: 45%");
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(1);
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("30.0000%");

    await hitbox.trigger("pointermove", { pointerId: 1, clientX: 110 });
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);

    await hitbox.trigger("pointermove", { pointerId: 1, clientX: 150 });
    expect(wrapper.get(".s-slider").attributes("style")).toContain("--s-slider-progress: 75%");
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(1);
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("70.0000%");

    await hitbox.trigger("pointerup", { pointerId: 1, clientX: 150 });
    expect(state.seek).toHaveBeenCalledWith(150000);
  });

  it("交叉重叠高潮区间在越过右侧标记后自动切换为最右侧标记作为起点", async () => {
    useSettingsStore().player.songHighlightEffect = "shimmer";
    state.fetch.mockResolvedValueOnce({
      ok: true,
      sources: [
        { platform: "netease", status: "available" },
        { platform: "kugou", status: "available" },
      ],
      data: {
        segments: [
          {
            platform: "netease",
            kind: "chorus",
            platformId: "186016",
            confidence: "exact-id",
            startMs: 40000,
            endMs: 140000,
          },
          {
            platform: "kugou",
            kind: "climax",
            platformId: "kg-overlap",
            confidence: "metadata",
            startMs: 80000,
            endMs: 144000,
          },
        ],
      },
    } satisfies SongHighlightResponse);

    useStatusStore().position = 60000;
    const wrapper = mountProgress();
    await flushPromises();
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("20.0000%");

    useStatusStore().position = 110000;
    await flushPromises();
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(1);
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("40.0000%");

    useStatusStore().position = 146000;
    await flushPromises();
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);
  });

  it("支持切换多种预置特效与预置/自定义双色配色，并同步全屏封面与暂停静止态", async () => {
    useStatusStore().position = 80000;
    const settings = useSettingsStore();
    settings.player.songHighlightEffect = "neon";
    settings.player.songHighlightColorPreset = "theme";

    const wrapper = mountProgress({
      cover: true,
      trackHeight: 8,
      hoverTrackHeight: 20,
      hideThumb: true,
    });
    await flushPromises();

    // 主题配色在封面模式下读取 --s-cover，且适配胶囊尺寸与悬停展开
    const effectEl = wrapper.get("[data-highlight-effect]");
    expect(effectEl.attributes("data-highlight-effect")).toBe("neon");
    expect(effectEl.attributes("style")).toContain("rgb(var(--s-cover))");
    expect(wrapper.findAll("[data-highlight-glow]")).toHaveLength(1);
    expect(wrapper.get("[data-highlight-pulse]").classes()).toContain(
      "player-progress-pulse--capsule",
    );
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("height: 8px");
    expect(wrapper.get("[data-highlight-marks-track]").attributes("style")).toContain(
      "height: 8px",
    );

    await wrapper.get(".s-slider").trigger("mouseenter");
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("height: 20px");
    expect(wrapper.get("[data-highlight-marks-track]").attributes("style")).toContain(
      "height: 20px",
    );

    await wrapper.get(".s-slider").trigger("mouseleave");
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("height: 8px");

    // 切换为自定义双色在封面模式下仍统一应用自定义色彩
    settings.player.songHighlightEffect = "wave";
    settings.player.songHighlightColorPreset = "custom";
    settings.player.songHighlightCustomColor = "#ff4488";
    settings.player.songHighlightCustomSecondaryColor = "#44ccff";
    await flushPromises();
    expect(wrapper.get("[data-highlight-effect]").attributes("data-highlight-effect")).toBe("wave");
    expect(wrapper.get("[data-highlight-effect]").attributes("style")).toContain("#ff4488");
    expect(wrapper.get("[data-highlight-effect]").attributes("style")).toContain("#44ccff");
    expect(wrapper.findAll("[data-highlight-glow]")).toHaveLength(0);

    // 暂停播放时保留当前效果元素但进入柔和静止态
    useStatusStore().state = "paused";
    await flushPromises();
    expect(wrapper.get("[data-highlight-effect]").attributes("data-highlight-paused")).toBe("true");
  });

  it("律动脉冲仅在处于高潮段、正在播放且可见时订阅 FFT，离开或暂停立即释放", async () => {
    const settings = useSettingsStore();
    settings.player.songHighlightEffect = "beat";
    useStatusStore().position = 20000;
    const wrapper = mountProgress();
    await flushPromises();

    // 未进入高潮时不订阅 FFT
    expect(state.acquireFft).not.toHaveBeenCalled();

    // 进入高潮后自动订阅
    useStatusStore().position = 80000;
    await flushPromises();
    expect(state.acquireFft).toHaveBeenCalledTimes(1);
    expect(state.releaseFft).not.toHaveBeenCalled();

    // 暂停后立即释放 FFT 订阅
    useStatusStore().state = "paused";
    await flushPromises();
    expect(state.releaseFft).toHaveBeenCalledTimes(1);

    // 恢复播放再次订阅，切回无特效后释放
    useStatusStore().state = "playing";
    await flushPromises();
    expect(state.acquireFft).toHaveBeenCalledTimes(2);

    settings.player.songHighlightEffect = "none";
    await flushPromises();
    expect(state.releaseFft).toHaveBeenCalledTimes(2);
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);
  });

  it("关闭进度条高潮标记或缺少结束时间时仍正常处理", async () => {
    useSettingsStore().player.songHighlightEffect = "flow";
    state.fetch.mockResolvedValueOnce({
      ok: true,
      sources: [{ platform: "kugou", status: "available" }],
      data: {
        segments: [
          {
            platform: "kugou",
            kind: "climax",
            platformId: "kg-2",
            confidence: "metadata",
            startMs: 100000,
          },
        ],
      },
    } satisfies SongHighlightResponse);
    useStatusStore().position = 150000;
    const wrapper = mountProgress();
    await flushPromises();

    expect(wrapper.findAll("[data-highlight-mark]")).toHaveLength(1);
    expect(wrapper.get("[data-highlight-pulse]").attributes("style")).toContain("50.0000%");

    useSettingsStore().player.showSongHighlightMarks = false;
    await flushPromises();
    expect(wrapper.findAll("[data-highlight-mark]")).toHaveLength(0);
    expect(wrapper.findAll("[data-highlight-pulse]")).toHaveLength(0);
  });
});
