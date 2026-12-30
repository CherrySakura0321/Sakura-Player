import { afterEach, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, shallowRef } from "vue";
import {
  DialogRoot,
  DialogTrigger,
  DialogTitle,
  DialogContent,
  DialogDescription,
  DialogClose,
} from "reka-ui";
import { useAnnualBackdrop } from "./useAnnualBackdrop";
import { extractColorFromImageUrl } from "@/utils/color";
import { flushPromises, mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import type { AnnualReport } from "@shared/types/stats";
import zh from "@/i18n/locales/zh-CN.json";
import StatsAnnualReport from "./StatsAnnualReport.vue";
import StatsCalendar from "./StatsCalendar.vue";

vi.mock("@/utils/color", () => ({ extractColorFromImageUrl: vi.fn() }));
vi.mock("@/stores/library", () => ({ useLibraryStore: () => ({}) }));
vi.mock("@/stores/playlist", () => ({ usePlaylistStore: () => ({ playlists: [] }) }));
vi.mock("@/composables/useToast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it("快速切年重开时忽略旧请求，翻页与换季复用同一对背景节点", async () => {
  const old = Promise.withResolvers<AnnualReport>();
  const playlist = Promise.withResolvers<{ id: string; title: string }>();
  const autumnColor = Promise.withResolvers<string>();
  vi.mocked(extractColorFromImageUrl).mockReturnValueOnce(autumnColor.promise);
  const recent: AnnualReport = {
    year: 2025,
    through: +new Date(2025, 11, 31),
    playCount: 1,
    dayCount: 1,
    trackCount: 1,
    listenedMs: 19000,
    song: null,
    artist: null,
    album: null,
    first: null,
    localCount: 1,
    monthly: [...Array(9).fill(0), 1, 0, 0],
    monthlySongs: Array(12).fill(null),
    hourly: Array(24).fill(0),
    seasons: [
      null,
      null,
      {
        track: { id: "a", title: "秋", artists: [], source: "local", duration: 19000, cover: "a" },
        playCount: 1,
      },
      null,
    ],
    night: null,
    longest: null,
    daily: [],
    streak: 1,
    favorites: [],
    previous: null,
    discoveries: { songs: 1, artists: 0, song: null, artist: null },
    rankings: { song: [], artist: [], album: [] },
  };
  const load = vi.fn((year: number) => (year === 2024 ? old.promise : Promise.resolve(recent)));
  const setFullscreen = vi.fn();
  const isFullscreen = vi.fn(async () => false);
  const off = vi.fn();
  vi.stubGlobal("api", {
    window: { setFullscreen, isFullscreen, onFullscreenChange: () => off },
    stats: {
      getReportYears: async () => [2025, 2024],
      getAnnualReport: load,
      saveAnnualPlaylist: () => playlist.promise,
    },
  });
  const wrapper = mount(StatsAnnualReport, {
    attachTo: document.body,
    global: {
      plugins: [createI18n({ legacy: false, locale: "zh-CN", messages: { "zh-CN": zh } })],
      components: {
        DialogRoot,
        DialogTrigger,
        DialogTitle,
        DialogContent,
        DialogDescription,
        DialogClose,
      },
      stubs: {
        SButton: { template: "<button><slot/></button>" },
        DialogPortal: { template: "<div><slot/></div>" },
        IconLucideX: true,
        IconLucideCalendarDays: true,
        SSelect: { name: "SSelect", template: "<span/>" },
        SLogo: true,
        SImg: true,
        SLoading: true,
        IconLucideChevronRight: true,
        IconLucideChevronLeft: true,
      },
    },
  });
  const entry = wrapper.get("button");
  await entry.trigger("click");
  await flushPromises();
  const select = wrapper.getComponent({ name: "SSelect" });
  select.vm.$emit("update:modelValue", 2024);
  select.vm.$emit("update:modelValue", 2025);
  await flushPromises();
  expect(wrapper.get(".annual-year").text()).toBe("2025");
  select.vm.$emit("update:modelValue", 2024);
  wrapper.getComponent({ name: "DialogRoot" }).vm.$emit("update:open", false);
  await flushPromises();
  await entry.trigger("click");
  await flushPromises();
  old.resolve({ ...recent, year: 2024 });
  await flushPromises();
  expect(wrapper.get(".annual-year").text()).toBe("2025");
  expect(load.mock.calls.flat()).toEqual([2025, 2024, 2025, 2024, 2025]);
  await wrapper
    .findAll("button")
    .find((b) => b.text() === "开启报告")!
    .trigger("click");
  expect(wrapper.text()).toContain("不到 1 分钟");
  await wrapper.get("[data-annual-report]").trigger("keydown", { key: "ArrowRight" });
  expect(wrapper.get("[data-chapter]").attributes("data-chapter")).toBe("habits");
  await wrapper.get("[data-annual-report]").trigger("keydown", { key: "ArrowLeft" });
  expect(wrapper.get("[data-chapter]").attributes("data-chapter")).toBe("total");
  const skies = new Set(wrapper.findAll(".annual-sky").map((layer) => layer.element));
  for (let i = 0; i < 4; i++)
    await wrapper.get("[data-annual-report]").trigger("keydown", { key: "ArrowRight" });
  expect(wrapper.get(".annual-sky.is-current").attributes("data-season")).toBe("autumn");
  const autumn = wrapper.get(".annual-sky.is-current .annual-season").element;
  autumnColor.resolve("#ffab35");
  await flushPromises();
  expect(wrapper.get(".annual-sky.is-current .annual-season").element).toBe(autumn);
  expect(wrapper.get(".annual-sky.is-current").attributes("style")).toContain("#ffab35");
  const scenes = new Set([autumn]);
  for (const [name, season] of [
    ["冬", "winter"],
    ["春", "spring"],
    ["秋", "autumn"],
    ["冬", "winter"],
    ["秋", "autumn"],
    ["夏", "summer"],
    ["春", "spring"],
  ]) {
    await wrapper
      .findAll("button")
      .find((b) => b.text() === name)!
      .trigger("click");
    for (const layer of wrapper.findAll(".annual-sky")) skies.add(layer.element);
    const current = wrapper.get(".annual-sky.is-current");
    expect(current.attributes("data-season")).toBe(season);
    const scene = current.get(".annual-season").element;
    const paths = scene.querySelectorAll("path");
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(path.namespaceURI).toBe("http://www.w3.org/2000/svg");
    if (season === "spring") {
      const fragment = scene.querySelector(".fragment")!;
      expect(fragment.querySelectorAll("path")).toHaveLength(1);
      expect(fragment.querySelector("path")?.getAttribute("fill")).toBe(
        `url(#${scene.querySelector("linearGradient")?.id})`,
      );
    }
    expect(scenes.has(scene)).toBe(false);
    scenes.add(scene);
  }
  expect(skies.size).toBe(2);
  for (let i = 0; i < 6; i++)
    await wrapper.get("[data-annual-report]").trigger("keydown", { key: "ArrowRight" });
  const save = wrapper.findAll("button").find((b) => b.text() === "保存年度歌单")!;
  save.element.focus();
  await save.trigger("click");
  expect(document.activeElement === wrapper.get("[data-local-keyboard]").element).toBe(true);
  playlist.resolve({ id: "pl", title: "年度歌单" });
  await flushPromises();
  expect(wrapper.text()).toContain("已保存到");
  expect(document.activeElement === wrapper.get("[data-local-keyboard]").element).toBe(true);
  wrapper.getComponent({ name: "SSelect" }).vm.$emit("update:modelValue", 2024);
  await flushPromises();
  expect(wrapper.find(".annual-sky[data-season]").exists()).toBe(false);
  wrapper.getComponent({ name: "DialogRoot" }).vm.$emit("update:open", false);
  await flushPromises();
  isFullscreen.mockResolvedValue(true);
  await entry.trigger("click");
  await flushPromises();
  wrapper.unmount();
  expect(setFullscreen.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(off).toHaveBeenCalledTimes(3);
});

it("统计页仍显示近九十天，报告保留全年位置且只计截止日以前的日期", async () => {
  const wrapper = mount(StatsCalendar, {
    props: { daily: [{ day: "2024-02-29", playCount: 3 }] },
    global: {
      plugins: [createI18n({ legacy: false, locale: "zh-CN", messages: { "zh-CN": zh } })],
    },
  });
  const visible = '[role="img"]:not([aria-hidden="true"])';
  expect(wrapper.findAll(visible)).toHaveLength(90);
  await wrapper.setProps({ year: 2024, through: +new Date(2024, 1, 29, 12) });
  expect(wrapper.findAll(visible)).toHaveLength(60);
  expect(wrapper.findAll('[role="img"]').length).toBeGreaterThanOrEqual(366);
  expect(wrapper.get('[aria-label^="2024-02-29"]').attributes("aria-label")).toContain("3 次播放");
  await wrapper.setProps({ through: +new Date(2024, 11, 31, 23) });
  expect(wrapper.findAll(visible)).toHaveLength(366);
  wrapper.unmount();
});

it("同年共用年度歌曲颜色，按章节取色，缺图不读取播放封面", async () => {
  const scope = effectScope();
  const report = shallowRef<AnnualReport | undefined>({
    song: { track: { cover: "song" } },
    artist: { track: { cover: "artist-track" }, artist: { avatar: "avatar" } },
    album: { track: { cover: "album-track", album: { cover: "album" } } },
    first: { track: { cover: "broken" } },
  } as AnnualReport);
  const chapter = ref("cover");
  const sample = vi
    .mocked(extractColorFromImageUrl)
    .mockImplementation(async (url) => (url === "broken" ? null : url));
  const color = scope.run(() => useAnnualBackdrop(report, chapter))!;
  for (const [page, expected] of [
    ["total", "song"],
    ["monthly", "song"],
    ["song", "song"],
    ["artist", "artist-track"],
    ["album", "album"],
    ["first", "song"],
    ["summary", "song"],
  ]) {
    chapter.value = page;
    await flushPromises();
    expect(color.value).toBe(expected);
  }
  expect(sample.mock.calls.map(([url]) => url)).toEqual([
    "song",
    "artist-track",
    "album",
    "broken",
  ]);
  report.value = { song: null } as AnnualReport;
  await nextTick();
  expect(color.value).toBeNull();
  scope.stop();
});

it("切年、快速翻页和退出时取消未完成的取色，晚到结果不可覆盖", async () => {
  const scope = effectScope();
  const report = shallowRef<AnnualReport | undefined>({
    song: { track: { cover: "old" } },
  } as AnnualReport);
  const chapter = ref("cover");
  const pending = Promise.withResolvers<string>();
  const sample = vi
    .mocked(extractColorFromImageUrl)
    .mockImplementation(async (url) => (url === "new" ? "blue" : pending.promise));
  const color = scope.run(() => useAnnualBackdrop(report, chapter))!;
  report.value = {
    song: { track: { cover: "new" } },
    first: { track: { cover: "slow" } },
  } as AnnualReport;
  await flushPromises();
  expect(sample.mock.calls[0][1]?.aborted).toBe(true);
  expect(color.value).toBe("blue");
  chapter.value = "first";
  await nextTick();
  chapter.value = "summary";
  await nextTick();
  expect(sample.mock.lastCall?.[1]?.aborted).toBe(true);
  pending.resolve("red");
  await flushPromises();
  expect(color.value).toBe("blue");
  report.value = undefined;
  await nextTick();
  expect(color.value).toBeNull();
  scope.stop();
});

it("选月和换季只采样对应代表曲，缺图回到同年歌曲", async () => {
  const scope = effectScope();
  const report = shallowRef({
    song: { track: { cover: "year" } },
    monthlySongs: [null, { track: { cover: "february" } }],
    seasons: [{ track: { cover: "spring" } }, null, { track: { cover: "autumn" } }, null],
  } as AnnualReport);
  const chapter = ref("seasons"),
    month = ref(1),
    season = ref(0);
  vi.mocked(extractColorFromImageUrl).mockImplementation(async (url) => url);
  const ink = scope.run(() => useAnnualBackdrop(report, chapter, season, month))!;
  await flushPromises();
  expect(ink.value).toBe("spring");
  season.value = 1;
  await flushPromises();
  expect(ink.value).toBe("year");
  season.value = 2;
  await flushPromises();
  expect(ink.value).toBe("autumn");
  chapter.value = "monthly";
  await flushPromises();
  expect(ink.value).toBe("february");
  month.value = 0;
  await flushPromises();
  expect(ink.value).toBe("year");
  scope.stop();
});
