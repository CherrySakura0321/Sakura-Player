import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { afterEach, expect, it, vi } from "vitest";
import type { LyricLine } from "@shared/types/lyrics";
import type { NowPlayingPositionSync, NowPlayingSnapshot } from "@shared/types/nowPlaying";
import { useNowPlayingSync } from "@windows/shared/composables/useNowPlayingSync";
import IslandLyricLine from "./IslandLyricLine.vue";

afterEach(() => vi.unstubAllGlobals());

it("初始化期间切歌时以新歌词为准，迟到的旧快照不能覆盖", async () => {
  const initial = Promise.withResolvers<NowPlayingSnapshot>();
  let change: ((data: NowPlayingSnapshot) => void) | undefined;
  const snapshot = {
    track: null,
    lyric: [],
    source: null,
    position: 0,
    state: "paused",
    playing: false,
    speed: 1,
    lyricOffsetMs: 0,
    sendTimestamp: Date.now(),
  } satisfies NowPlayingSnapshot;
  vi.stubGlobal("api", {
    nowPlaying: {
      requestSnapshot: () => initial.promise,
      onPositionSync: () => vi.fn(),
      onLyricChange: (callback: typeof change) => {
        change = callback;
        return vi.fn();
      },
      onLyricOffsetChange: () => vi.fn(),
    },
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        const { track } = useNowPlayingSync({ logTag: "island", pickIndex: () => -1 });
        return () => h("span", track.value?.id);
      },
    }),
  );
  try {
    change?.({
      ...snapshot,
      track: { id: "new", title: "新曲", source: "local", artists: [], duration: 2000 },
    });
    initial.resolve(snapshot);
    await flushPromises();
    expect(wrapper.text()).toBe("new");
  } finally {
    wrapper.unmount();
  }
});

it("窗口在初始快照返回前销毁时不留下订阅或动画帧", async () => {
  const snapshot = Promise.withResolvers<unknown>();
  const off = vi.fn();
  const subscribe = vi.fn(() => off);
  const frame = vi.fn(() => 1);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("api", {
    nowPlaying: {
      requestSnapshot: () => snapshot.promise,
      onPositionSync: subscribe,
      onLyricChange: subscribe,
      onLyricOffsetChange: subscribe,
    },
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        useNowPlayingSync({ logTag: "island", pickIndex: () => -1 });
        return () => null;
      },
    }),
  );
  wrapper.unmount();
  snapshot.resolve({ lyric: [], position: 0, playing: true, sendTimestamp: Date.now() });
  await flushPromises();
  expect(off).toHaveBeenCalledTimes(subscribe.mock.calls.length);
  expect(frame).not.toHaveBeenCalled();
});

it("两行共用播放时钟，暂停后停止逐帧更新，跳转与重新启用逐字时立即对齐", async () => {
  const line: LyricLine = {
    startTime: 0,
    endTime: 2000,
    isBG: false,
    isDuet: false,
    translatedLyric: "",
    romanLyric: "",
    words: [
      { word: "甲", startTime: 0, endTime: 1000 },
      { word: "乙", startTime: 1000, endTime: 2000 },
    ],
  };
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    frames.set(++id, fn);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  /** 执行这一帧开始前已注册的回调 */
  const step = () => {
    const batch = Array.from(frames.values());
    frames.clear();
    batch.forEach((fn) => fn(performance.now()));
  };
  let sync!: (data: NowPlayingPositionSync) => void;
  const paused = {
    position: 500,
    playing: false,
    state: "paused",
    speed: 1,
    sendTimestamp: Date.now(),
  } as const;
  vi.stubGlobal("api", {
    nowPlaying: {
      requestSnapshot: async () => ({ ...paused, lyric: [line], lyricOffsetMs: 0 }),
      onPositionSync: (callback: typeof sync) => {
        sync = callback;
        return vi.fn();
      },
      onLyricChange: () => vi.fn(),
      onLyricOffsetChange: () => vi.fn(),
    },
  });
  const enabled = ref(true);
  const wrapper = mount(
    defineComponent({
      setup() {
        useNowPlayingSync({ logTag: "island", pickIndex: () => 0 });
        return () =>
          [0, 1].map((key) =>
            h(IslandLyricLine, {
              key,
              line,
              fontSize: 18,
              fontWeight: 500,
              wordByWord: enabled.value,
            }),
          );
      },
    }),
  );
  try {
    await flushPromises();
    expect(frames.size).toBe(1);
    step();
    expect(frames.size).toBe(0);
    const first = wrapper.get(".dl-word").element as HTMLElement;
    const half = first.style.cssText;
    expect(half).toContain("50%");
    sync({ ...paused, position: 1550 });
    step();
    expect(first.style.cssText).not.toBe(half);
    sync(paused);
    step();
    expect(first.style.cssText).toBe(half);
    enabled.value = false;
    await flushPromises();
    expect(wrapper.findAll(".dl-static")).toHaveLength(2);
    enabled.value = true;
    await flushPromises();
    expect((wrapper.get(".dl-word").element as HTMLElement).style.cssText).toBe(half);
    sync({ ...paused, playing: true, state: "playing", sendTimestamp: Date.now() });
    step();
    expect(frames.size).toBe(1);
  } finally {
    wrapper.unmount();
  }
  expect(frames.size).toBe(0);
});
