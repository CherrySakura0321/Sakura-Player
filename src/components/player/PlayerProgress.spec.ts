import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, disposePinia, getActivePinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";
import type { SongHighlightResponse } from "@shared/types/songHighlight";

const state = vi.hoisted(() => ({
  media: { track: null as Track | null },
  status: { position: 0, duration: 200000, trackLoading: false, transitioning: false },
  settings: {
    player: {
      showSongHighlight: true,
      showSongHighlightMarks: true,
      showProgressTooltip: true,
    },
  },
  fetch: vi.fn(),
  seek: vi.fn(),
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
 * 挂载带有真实 SSlider 的进度条组件以验证高潮标记、多彩脉冲与悬停展开行为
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
    position: 0,
    duration: 200000,
    trackLoading: false,
    transitioning: false,
  });
  Object.assign(useSettingsStore().player, {
    showSongHighlight: true,
    showSongHighlightMarks: true,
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
  Object.assign(window, { api: { apis: { getSongHighlight: state.fetch } } });
});

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  const pinia = getActivePinia();
  if (pinia) disposePinia(pinia);
});

describe("进度条高潮标记与多彩脉冲效果", () => {
  it("仅在起点绘制不超出轨道的白色黑边细线，未进入高潮不显示脉冲", async () => {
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
  });

  it("高潮期间从最右侧已过标记起显示连贯脉冲，结束后恢复普通进度条，拖拽时实时跟上", async () => {
    const wrapper = mountProgress();
    await flushPromises();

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

    // 进入第二段高潮后以第二段起点（最右侧已过标记）为起点显示单条连贯脉冲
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

    // 手动拖拽进出高潮时实时同步脉冲，无需等到松手提交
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

  it("适配 Apple 主题悬停扩大效果与封面主题类名", async () => {
    useStatusStore().position = 80000;
    const wrapper = mountProgress({
      cover: true,
      trackHeight: 8,
      hoverTrackHeight: 20,
      hideThumb: true,
    });
    await flushPromises();

    expect(wrapper.get(".player-progress").classes()).toContain("player-progress--cover");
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
    expect(wrapper.get("[data-highlight-marks-track]").attributes("style")).toContain(
      "height: 8px",
    );
  });

  it("关闭进度条高潮标记或缺少结束时间时仍正常处理", async () => {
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
