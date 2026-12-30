<script setup lang="ts">
import type { AnnualReport } from "@shared/types/stats";
import { useLibraryStore } from "@/stores/library";
import { usePlaylistStore } from "@/stores/playlist";
import { usePopupZIndex } from "@/composables/useZIndex";
import { useAnnualBackdrop } from "./useAnnualBackdrop";
import AnnualMoments from "./AnnualMoments.vue";
import AnnualSeason from "./AnnualSeason.vue";
import { toast } from "@/composables/useToast";

const { t, locale } = useI18n();
const library = useLibraryStore();
const playlists = usePlaylistStore();
const open = ref(false);
const years = ref<number[]>([]);
const year = ref<number>();
const report = shallowRef<AnnualReport>();
const failed = ref(false);
const saving = ref(false);
const saved = ref<string>();
const month = ref(0);
const page = ref(0);
const content = ref<HTMLElement>();
const { zIndex, onOpenChange } = usePopupZIndex();
const seasonNames = ["spring", "summer", "autumn", "winter"];
const season = ref(0);
const seasonalSong = computed(() => report.value?.seasons[season.value]);
const hasSeasonPlays = computed(() =>
  report.value?.monthly.some(
    (count, index) => count > 0 && Math.floor(((index + 10) % 12) / 3) === season.value,
  ),
);
const monthlySong = computed(() => report.value?.monthlySongs[month.value]);
const matchingSeasons = computed(() => {
  const song = seasonalSong.value?.track;
  if (!song) return [];
  return report.value!.seasons.flatMap((entry, i) => {
    const track = entry?.track;
    return track &&
      track.source === song.source &&
      track.id === song.id &&
      track.serverId === song.serverId &&
      (track.serverRevision ?? 0) === (song.serverRevision ?? 0)
      ? [{ name: seasonNames[i], plays: entry.playCount }]
      : [];
  });
});
const expanded = ref(false);
const chapterOrder = [
  "cover",
  "total",
  "habits",
  "calendar",
  "monthly",
  "seasons",
  "favorites",
  "discoveries",
  "changes",
  "song",
  "artist",
  "album",
  "first",
  "summary",
] as const;
const chapters = computed(() =>
  chapterOrder.filter((key) => {
    if (key === "favorites") return report.value?.favorites.length;
    if (key === "changes") return !!report.value?.previous;
    return true;
  }),
);
const chapter = computed(() => chapters.value[page.value]);
const ranking = computed(() => {
  const key = chapter.value;
  if (!report.value || (key !== "artist" && key !== "song" && key !== "album")) return [];
  return report.value.rankings[key].map((item, index) => ({
    title:
      key === "album"
        ? item.track.album?.name
        : key === "artist"
          ? report.value!.rankings.artist[index].artist.name
          : item.track.title,
    cover:
      key === "album"
        ? item.track.album?.cover || item.track.cover
        : key === "artist"
          ? report.value!.rankings.artist[index].artist.avatar || item.track.cover
          : item.track.cover,
    count: item.playCount,
  }));
});
/** 切换榜单时将焦点放回展开或返回按钮 */
const toggleRanking = async () => {
  expanded.value = !expanded.value;
  await nextTick();
  content.value?.querySelector<HTMLElement>("[data-ranking]")?.focus({ preventScroll: true });
};
/**
 * 在榜单中先返回本章
 * @param event - 弹层退出按键
 */
const onEscape = (event: KeyboardEvent) => {
  if (!expanded.value) return;
  event.preventDefault();
  void toggleRanking();
};
const color = useAnnualBackdrop(
  computed(() => (open.value ? report.value : undefined)),
  chapter,
  season,
  month,
);
// 复用两层全屏渐变，避免每次换色都为新的动画节点分配位图
const activeSeason = computed(() =>
  chapter.value === "seasons" ? seasonNames[season.value] : undefined,
);
const skies = ref<{ ink: string | null; season?: string; scene?: symbol }[]>([{ ink: null }]);
const foreground = ref(0);
watch([report, color, activeSeason], ([data, ink, name], [previous]) => {
  // 当季封面稍晚完成采色时只更新色调，保留正在淡出的上一季
  const current = skies.value[foreground.value];
  if (data === previous && name && current.season === name) {
    current.ink = ink;
    return;
  }
  // 每次入场只重建季节装饰，避免复用 SVG 时内部路径被创建为 HTML，动画也从头开始
  const sky = { ink, season: name, scene: name ? Symbol(name) : undefined };
  if (!data || data !== previous) {
    foreground.value = 0;
    skies.value = [sky];
    return;
  }
  foreground.value = 1 - foreground.value;
  skies.value[foreground.value] = sky;
});
const backwards = ref(false);
/** 在当前控件即将禁用或移除前，将键盘焦点留在报告内 */
const focusReport = () => {
  content.value?.closest<HTMLElement>("[data-annual-report]")?.focus({ preventScroll: true });
};
watch(page, (next, previous) => {
  backwards.value = next < previous;
  if (!content.value) return;
  content.value.scrollTop = 0;
  // 换页会移除当前按钮，先把键盘焦点留在报告内
  if (
    content.value.contains(document.activeElement) ||
    !next ||
    next === chapters.value.length - 1
  ) {
    focusReport();
  }
});
const yearOptions = computed(() => years.value.map((value) => ({ value, label: String(value) })));
const minutes = computed(() => Math.floor((report.value?.listenedMs ?? 0) / 60000));
const through = computed(() => report.value && new Date(report.value.through));
const peak = computed(() => (report.value ? Math.max(...report.value.monthly) : 0));
let request = 0;

/**
 * 首次打开时重查可用年份，切换年份时忽略过期响应
 * @param selected - 要查看的年份，默认选最近有记录的一年
 */
const load = async (selected?: number): Promise<void> => {
  if (content.value?.contains(document.activeElement)) focusReport();
  const current = ++request;
  failed.value = false;
  year.value = selected;
  report.value = undefined;
  page.value = 0;
  expanded.value = false;
  saved.value = undefined;
  try {
    if (selected === undefined) {
      years.value = [];
      const available = await window.api.stats.getReportYears();
      if (current !== request) return;
      years.value = available;
      selected = available[0] ?? new Date().getFullYear();
      year.value = selected;
    }
    const result = await window.api.stats.getAnnualReport(selected);
    if (current !== request) return;
    report.value = result;
    month.value = result.monthly.indexOf(peak.value);
    season.value = Math.max(0, result.seasons.findIndex(Boolean));
  } catch {
    if (current === request) failed.value = true;
  }
};

watch(open, (active, _, onCleanup) => {
  onOpenChange(active);
  if (!active) return;
  void load();
  let closed = false;
  let entered = false;
  const off = window.api.window.onFullscreenChange(async (full) => {
    // 快速重开时上一次的退出通知可能晚于新的全屏请求
    if (full) return;
    const stillFull = await window.api.window.isFullscreen().catch(() => false);
    if (!stillFull && !closed) {
      entered = false;
      open.value = false;
    }
  });
  // 无法确认原窗口状态时保留窗口原样，报告仍可在窗口内阅读
  void window.api.window
    .isFullscreen()
    .then((full) => {
      if (!closed && !full) {
        entered = true;
        window.api.window.setFullscreen(true);
      }
    })
    .catch(() => {});
  onCleanup(() => {
    request++;
    closed = true;
    off();
    if (entered) window.api.window.setFullscreen(false);
  });
});

/**
 * 在当前年度内翻页，首尾不循环
 * @param step - 翻页方向
 */
const turn = (step: number): void => {
  if (!report.value?.playCount) return;
  if (expanded.value) {
    if (step < 0) void toggleRanking();
    return;
  }
  page.value = Math.min(chapters.value.length - 1, Math.max(0, page.value + step));
};

/**
 * 只处理一次方向键，年份菜单保留自己的键盘操作
 * @param event - 报告区域内的按键
 */
const onKey = (event: KeyboardEvent) => {
  if (event.defaultPrevented || (event.target as Element).closest('[role="listbox"]')) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  turn(event.key === "ArrowLeft" ? -1 : 1);
};

usePointerSwipe(content, {
  onSwipeEnd: (event, direction) => {
    if (event.type === "pointercancel" || !report.value?.playCount) return;
    if (direction === "left") turn(1);
    if (direction === "right") turn(-1);
  },
});

/**
 * 取报告和总览共用的封面与文字
 * @returns 按报告顺序排列的年度歌曲、艺术家、专辑与首曲
 */
const highlights = computed(() => {
  if (!report.value) return [];
  const { song, artist, album, first } = report.value;
  return [
    {
      key: "song",
      title: song?.track.title,
      cover: song?.track.cover,
      count: song?.playCount,
      detail: [song?.track.artists?.map((item) => item.name).join(" / "), song?.track.album?.name]
        .filter(Boolean)
        .join(" · "),
    },
    {
      key: "artist",
      title: artist?.artist.name,
      cover:
        (artist?.track.source === "local"
          ? library.getArtistAvatar(artist.artist.name)
          : undefined) ??
        artist?.artist.avatar ??
        artist?.track.cover,
      count: artist?.playCount,
    },
    {
      key: "album",
      title: album?.track.album?.name,
      cover: album?.track.album?.cover ?? album?.track.cover,
      count: album?.playCount,
    },
    {
      key: "first",
      title: first?.track?.title,
      cover: first?.track?.cover,
      detail: first?.track?.artists?.map((item) => item.name).join(" / "),
    },
  ];
});
const selectedItem = computed(() => highlights.value.find((item) => item.key === chapter.value));

/**
 * 按界面语言显示次数和单复数
 * @param count - 播放次数
 * @returns 格式化的播放次数
 */
const formatPlays = (count: number): string =>
  t("stats.plays", { count: count.toLocaleString(locale.value) }, count);

/** 将仍在曲库里的年度歌曲保存到新歌单 */
const save = async (): Promise<void> => {
  const current = report.value;
  if (!current?.localCount || saving.value || saved.value) return;
  // 保存按钮进入加载状态后会失焦，先让方向键继续由报告处理
  focusReport();
  saving.value = true;
  try {
    const title = t("stats.annual.name", { year: current.year });
    const playlist = await window.api.stats.saveAnnualPlaylist(
      current.year,
      current.through,
      title,
    );
    playlists.playlists = [
      playlist,
      ...playlists.playlists.filter((item) => item.id !== playlist.id),
    ];
    if (current === report.value) saved.value = playlist.title;
    toast.success(t("stats.annual.saved", { name: playlist.title }));
  } catch {
    toast.error(t("stats.annual.saveFailed"));
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger as-child>
      <SButton
        type="primary"
        variant="outline"
        size="auto"
        block
        class="gap-3 rounded-xl px-4 py-3 text-base"
      >
        <template #icon><IconLucideCalendarDays /></template>
        {{ t("stats.annual.title") }}
        <IconLucideChevronRight class="ml-auto size-4" />
      </SButton>
    </DialogTrigger>
    <DialogPortal>
      <DialogContent
        data-annual-report
        data-local-keyboard
        class="annual app-no-drag fixed inset-0 flex flex-col overflow-hidden select-none"
        :style="{ zIndex }"
        @close-auto-focus="!open && (report = undefined)"
        @escape-key-down="onEscape"
        @keydown="onKey"
      >
        <div class="absolute inset-0 pointer-events-none" aria-hidden="true">
          <div
            v-for="(sky, index) in skies"
            :key="index"
            :data-season="sky.season"
            class="annual-sky absolute"
            :class="{ 'is-current': foreground === index }"
            :style="sky.ink ? { '--ink': sky.ink } : {}"
          >
            <AnnualSeason v-if="sky.season" :key="sky.scene" :season="sky.season" />
          </div>
          <div
            class="annual-horizon"
            :class="{ 'is-cover': chapter === 'cover' && report?.playCount }"
          />
        </div>
        <header class="relative flex items-center gap-4">
          <SLogo :size="34" />
          <DialogTitle class="flex-1 text-lg font-semibold">
            {{ t("stats.annual.title") }}
          </DialogTitle>
          <DialogDescription class="sr-only">{{ t("stats.annual.title") }}</DialogDescription>
          <div v-if="years.length" class="w-26">
            <SSelect
              :model-value="year"
              :options="yearOptions"
              round
              portal-target="[data-annual-report]"
              :disabled="years.length < 2 || saving"
              @update:model-value="load(Number($event))"
            />
          </div>
          <DialogClose as-child>
            <SButton circle variant="secondary" :aria-label="t('common.close')">
              <template #icon><IconLucideX /></template>
            </SButton>
          </DialogClose>
        </header>
        <div
          ref="content"
          class="relative min-h-0 flex-1 overflow-y-auto touch-pan-y"
          aria-live="polite"
        >
          <div
            :key="(report?.year ?? 'pending') + chapter + expanded"
            class="annual-page mx-auto flex min-h-full flex-col items-center justify-center text-center"
            :class="{ 'is-back': backwards }"
            :data-chapter="chapter"
          >
            <template v-if="failed">
              <p>{{ t("stats.annual.failed") }}</p>
              <SButton @click="load(year)">{{ t("common.retry") }}</SButton>
            </template>
            <SLoading v-else-if="!report" class="size-6 text-primary/60" />
            <template v-else-if="!report.playCount">
              <SLogo :size="64" />
              <p class="text-on-surface-variant">{{ t("stats.annual.empty") }}</p>
            </template>
            <template v-else-if="chapter === 'cover'">
              <h2 class="annual-year font-bold">{{ report.year }}</h2>
              <p
                v-if="through && report.year === new Date().getFullYear()"
                class="text-on-surface-variant"
              >
                {{
                  t("stats.annual.through", {
                    date: through.toLocaleDateString(locale, { month: "long", day: "numeric" }),
                  })
                }}
              </p>
              <SButton type="primary" round size="large" @click="turn(1)">
                {{ t("stats.annual.start") }}
              </SButton>
            </template>
            <template v-else-if="chapter === 'total' || chapter === 'summary'">
              <h2 v-if="chapter === 'summary'" class="text-xl font-semibold">
                {{ t("stats.annual.summary", { year: report.year }) }}
              </h2>
              <div class="flex flex-col gap-2">
                <strong
                  v-if="minutes"
                  class="tabular-nums"
                  :class="chapter === 'total' ? 'annual-number' : 'annual-summary-number'"
                >
                  {{ minutes.toLocaleString(locale) }}
                </strong>
                <span class="text-lg font-medium">
                  {{ minutes ? t("stats.annual.minutes", minutes) : t("stats.annual.less") }}
                </span>
              </div>
              <div class="grid w-full grid-cols-3 gap-3">
                <div
                  v-for="(value, key) in {
                    plays: report.playCount,
                    songs: report.trackCount,
                    days: report.dayCount,
                  }"
                  :key="key"
                >
                  <div class="annual-count font-bold tabular-nums">
                    {{ value.toLocaleString(locale) }}
                  </div>
                  <span class="text-on-surface-variant">{{ t("stats.annual." + key) }}</span>
                </div>
              </div>
              <div v-if="chapter === 'summary'" class="grid w-full grid-cols-2 gap-x-4 gap-y-2">
                <SButton
                  v-for="item in highlights"
                  :key="item.key"
                  variant="ghost"
                  size="auto"
                  class="min-w-0 gap-3 rounded-xl p-1.5 text-left"
                  @click="page = chapters.findIndex((key) => key === item.key)"
                >
                  <SImg
                    :src="item.cover"
                    class="annual-thumb shrink-0"
                    :class="item.key === 'artist' ? 'rounded-full' : 'rounded-lg'"
                  />
                  <div class="min-w-0 flex-1">
                    <div class="text-xs text-on-surface-variant">
                      {{ t("stats.annual." + item.key) }}
                    </div>
                    <div class="truncate text-base font-semibold">
                      {{ item.title || t("stats.annual.missing") }}
                    </div>
                  </div>
                  <IconLucideChevronRight class="size-4 shrink-0 text-on-surface-variant" />
                </SButton>
                <p class="col-span-full mt-2 text-xs text-on-surface-variant">
                  {{
                    saved
                      ? t("stats.annual.saved", { name: saved })
                      : report.localCount
                        ? t("stats.annual.local", report.localCount)
                        : t("stats.annual.none")
                  }}
                </p>
              </div>
            </template>
            <AnnualMoments
              v-else-if="
                ['habits', 'calendar', 'favorites', 'discoveries', 'changes'].includes(chapter)
              "
              :report="report"
              :chapter="chapter"
            />
            <template v-else-if="chapter === 'seasons'">
              <h2 class="text-xl font-semibold">{{ t("stats.annual.seasons") }}</h2>
              <div class="flex gap-3">
                <SButton
                  v-for="(name, i) in seasonNames"
                  :key="name"
                  type="primary"
                  round
                  :aria-pressed="season === i"
                  :variant="season === i ? 'filled' : 'secondary'"
                  @click="season = i"
                >
                  {{ t("stats.annual." + name) }}
                </SButton>
              </div>
              <p>{{ t("stats.annual." + seasonNames[season] + "Dates") }}</p>
              <div
                v-if="seasonalSong"
                :key="season"
                class="annual-season-song flex flex-col items-center gap-4"
              >
                <SImg
                  :src="seasonalSong.track.cover"
                  class="size-[min(31vh,35vw)] rounded-2xl shadow-xl"
                />
                <strong class="text-3xl">{{ seasonalSong.track.title }}</strong>
                <div class="flex flex-wrap gap-4 justify-center text-lg">
                  <span
                    v-for="entry in matchingSeasons"
                    :key="entry.name"
                    :class="
                      entry.name === seasonNames[season] ? 'font-bold' : 'text-on-surface-variant'
                    "
                  >
                    {{ t("stats.annual." + entry.name) }} · {{ formatPlays(entry.plays) }}
                  </span>
                </div>
              </div>
              <p v-else>{{ t(hasSeasonPlays ? "stats.annual.missing" : "stats.annual.empty") }}</p>
            </template>
            <template v-else-if="chapter === 'monthly'">
              <h2 class="text-lg font-semibold">{{ t("stats.annual.monthly") }}</h2>
              <div class="text-on-surface-variant">
                {{ new Date(report.year, month, 1).toLocaleDateString(locale, { month: "long" }) }}
              </div>
              <strong class="text-5xl text-primary tabular-nums">
                {{ formatPlays(report.monthly[month]) }}
              </strong>
              <div class="annual-months grid w-full grid-cols-12 gap-1">
                <SButton
                  v-for="(count, index) in report.monthly"
                  :key="index"
                  size="auto"
                  variant="ghost"
                  class="flex-col justify-end! text-xs tabular-nums"
                  :aria-pressed="month === index"
                  :aria-label="
                    new Date(report.year, index, 1).toLocaleDateString(locale, { month: 'long' }) +
                    ' · ' +
                    formatPlays(count)
                  "
                  :disabled="through && index > through.getMonth()"
                  @click="month = index"
                >
                  <span
                    class="annual-bar w-1/2 rounded-full bg-primary"
                    :class="month === index ? '' : 'opacity-25'"
                    :style="{
                      height: (count / peak) * 80 + '%',
                      animationDelay: index * 24 + 'ms',
                    }"
                  />
                  <span
                    :class="month === index ? 'font-bold text-primary' : 'text-on-surface-variant'"
                  >
                    {{ index + 1 }}
                  </span>
                </SButton>
              </div>
              <div v-if="monthlySong" class="flex gap-4 items-center text-left">
                <SImg :src="monthlySong.track.cover" class="size-16 shrink-0 rounded-xl" />
                <div>
                  <p>
                    {{ t("stats.annual.monthSong") }} ·
                    {{ formatPlays(monthlySong.playCount) }}
                  </p>
                  <strong class="text-xl">{{ monthlySong.track.title }}</strong>
                </div>
              </div>
              <p v-else>
                {{ report.monthly[month] ? t("stats.annual.missing") : t("stats.annual.empty") }}
              </p>
            </template>
            <template v-else-if="expanded && ranking.length">
              <h2 class="text-2xl font-semibold">{{ t("stats.annual." + chapter) }}</h2>
              <ol class="grid w-full gap-x-6 gap-y-3 sm:grid-cols-2 text-left">
                <li
                  v-for="(item, index) in ranking"
                  :key="index"
                  class="flex items-center gap-3 min-w-0"
                >
                  <span class="w-6 font-semibold tabular-nums">{{ index + 1 }}</span>
                  <SImg
                    :src="item.cover"
                    class="annual-thumb shrink-0"
                    :class="chapter === 'artist' ? 'rounded-full' : 'rounded-lg'"
                  />
                  <div class="min-w-0">
                    <p class="font-semibold truncate text-lg">{{ item.title }}</p>
                    <span class="text-on-surface-variant">{{ formatPlays(item.count) }}</span>
                  </div>
                </li>
              </ol>
              <SButton data-ranking round type="primary" @click="toggleRanking">
                {{ t("stats.annual.back") }}
              </SButton>
            </template>
            <template v-else-if="selectedItem">
              <div
                v-if="selectedItem.title"
                class="annual-art"
                :class="{ 'is-artist': chapter === 'artist' }"
              >
                <SImg :src="selectedItem.cover" class="size-full pointer-events-none" />
              </div>
              <div class="annual-detail flex flex-col gap-4 min-w-0">
                <h2 class="text-xl font-semibold">{{ t("stats.annual." + selectedItem.key) }}</h2>
                <template v-if="chapter === 'first' && report.first">
                  <p>
                    {{
                      new Date(report.first.startedAt).toLocaleDateString(locale, {
                        dateStyle: "long",
                      })
                    }}
                  </p>
                  <strong class="annual-time">
                    {{
                      new Date(report.first.startedAt).toLocaleTimeString(locale, {
                        hour: "2-digit",
                        minute: "2-digit",
                        hourCycle: "h23",
                      })
                    }}
                  </strong>
                </template>
                <h3 class="annual-title font-bold">
                  {{ selectedItem.title || t("stats.annual.missing") }}
                </h3>
                <p v-if="selectedItem.detail" class="text-lg text-on-surface-variant">
                  {{ selectedItem.detail }}
                </p>
                <strong v-if="selectedItem.count" class="text-2xl">
                  {{ formatPlays(selectedItem.count) }}
                </strong>
                <SButton
                  v-if="ranking.length"
                  data-ranking
                  round
                  type="primary"
                  class="w-fit"
                  @click="toggleRanking"
                >
                  {{ t("stats.annual.ranking", ranking.length) }}
                </SButton>
              </div>
            </template>
            <SButton
              v-if="chapter === 'summary' && report?.localCount && !saved"
              type="primary"
              round
              size="large"
              :loading="saving"
              @pointerdown.stop
              @click.stop="save"
            >
              {{ t("stats.annual.save") }}
            </SButton>
          </div>
        </div>
        <footer class="relative flex items-center justify-center gap-6">
          <template v-if="report?.playCount && !expanded">
            <SButton
              circle
              variant="secondary"
              :aria-label="t('common.prev')"
              :disabled="!page"
              @click="turn(-1)"
            >
              <template #icon><IconLucideChevronLeft /></template>
            </SButton>
            <div
              class="flex items-center gap-2"
              role="img"
              :aria-label="page + 1 + ' / ' + chapters.length"
            >
              <span
                v-for="(key, index) in chapters"
                :key="key"
                class="annual-dot rounded-full bg-primary"
                :class="{ 'is-active': index === page }"
              />
            </div>
            <SButton
              circle
              variant="secondary"
              :aria-label="t('common.next')"
              :disabled="page === chapters.length - 1"
              @click="turn(1)"
            >
              <template #icon><IconLucideChevronRight /></template>
            </SButton>
          </template>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.annual {
  --s-primary: 255 255 255;
  --s-on-primary: 22 25 36;
  --s-on-surface: 255 255 255;
  --s-on-surface-variant: 232 234 244;
  --s-surface-bright: 30 34 50;
  --liquid-surface: #1e2232;
  --liquid-text: white;
  color: white;
  background: #111521;
  isolation: isolate;
}
.annual :focus-visible {
  outline: 2px solid white;
  outline-offset: 3px;
}
.annual header,
.annual footer {
  padding: clamp(14px, 3vh, 36px) 4vw;
}
.annual [role="combobox"] {
  background: rgb(0 0 0 / 15%);
  opacity: 1;
}
.annual [role="listbox"] {
  background: #202334;
  color: white;
}
.annual-sky {
  --ink: #666972;
  --base: oklch(from var(--ink) 0.33 min(c, 0.13) h);
  --light: oklch(from var(--ink) 0.64 min(calc(c * 1.25), 0.23) h);
  --twin: oklch(from var(--ink) 0.55 min(c, 0.22) calc(h + 58));
  --glow: color-mix(in srgb, var(--light) 78%, transparent);
  inset: -4%;
  background:
    radial-gradient(ellipse 58% 52% at 12% 66%, var(--glow), transparent 95%),
    radial-gradient(
      ellipse 62% 52% at 94% 51%,
      color-mix(in srgb, var(--twin) 78%, transparent),
      transparent 94%
    ),
    radial-gradient(ellipse 70% 42% at 55% 90%, var(--glow), transparent),
    linear-gradient(165deg, #080a15 -12%, var(--base) 48%, #0a0b1c 110%);
  overflow: hidden;
}
html.dark .annual-sky {
  --ink: #393b44;
}
.annual-sky[data-season] {
  --light: color-mix(in oklab, var(--season-light) 81%, var(--ink));
  --twin: color-mix(in oklab, var(--season-twin) 88%, var(--ink));
}
.annual-sky[data-season="spring"] {
  --base: #54243f;
  --season-light: #fa769b;
  --season-twin: #9262af;
  --petal: #ffdce9;
}
.annual-sky[data-season="summer"] {
  --base: #043c54;
  --season-light: #04b9bd;
  --season-twin: #2084d0;
  --petal: #abffff;
}
.annual-sky[data-season="autumn"] {
  --base: #512119;
  --season-light: #f29324;
  --season-twin: #b3351e;
  --petal: #ffbc53;
}
.annual-sky[data-season="winter"] {
  --base: #202f51;
  --season-light: #6aabec;
  --season-twin: #6c76a3;
  --petal: #effaff;
}
.annual-horizon {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 76% 56% at 50% 126%,
    #090916 5%,
    #0a0a1aca 74%,
    #14132999 91%,
    #ffffff45 99%,
    #fff 99.7%,
    #ffffffa6 100%,
    #ffffff22 105%,
    transparent 122%
  );
  transform: translateY(31%);
  opacity: 0;
}
.annual-horizon.is-cover {
  transform: none;
  opacity: 1;
}
.annual-page {
  width: min(92vw, 780px);
  padding: 16px 0;
  gap: clamp(12px, 3vh, 40px);
  overflow-wrap: anywhere;
  text-shadow: 0 2px 18px #0002;
}
.annual-page[data-chapter="cover"] {
  padding-bottom: 10vh;
}
.annual-year,
.annual-number,
.annual-time,
.annual-summary-number {
  line-height: 1;
  letter-spacing: -0.05em;
  font-variant-numeric: tabular-nums;
}
.annual-year {
  font-size: min(29vh, 32vw);
  text-shadow: 0 0 45px #ffffff40;
}
.annual-number {
  font-size: min(22vh, 18vw);
}
.annual-summary-number {
  font-size: clamp(38px, 8vh, 110px);
}
.annual-count {
  font-size: clamp(26px, 5vh, 64px);
}
.annual-months {
  height: min(27vh, 340px);
}
.annual-bar {
  max-width: 28px;
  transform-origin: bottom;
}
.annual-page[data-chapter="summary"] {
  gap: clamp(8px, 1.8vh, 22px);
}
.annual-thumb {
  width: clamp(40px, 7vh, 84px);
  aspect-ratio: 1;
}
.annual-page:has(.annual-art) {
  width: min(89vw, 1200px);
  flex-direction: row;
  gap: min(9vw, 128px);
  text-align: left;
}
.annual-detail {
  max-width: min(45vw, 520px);
}
.annual-title {
  font-size: clamp(28px, 4vw, 70px);
  line-height: 1.16;
  text-wrap: balance;
}
.annual-time {
  font-size: clamp(60px, 9vw, 140px);
}
.annual-art {
  width: min(35vw, 50vh, 480px);
  flex-shrink: 0;
  border-radius: 6%;
  aspect-ratio: 1;
  position: relative;
  isolation: isolate;
  box-shadow: 0 24px 70px #07091845;
}
.annual-art .isolate {
  border-radius: inherit;
}
.annual-art.is-artist {
  border-radius: 50%;
}
.annual-art::before,
.annual-art::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: #fff2;
  border: 1px solid #fff3;
  transform: rotate(-8deg);
}
.annual-art::after {
  transform: rotate(7deg);
}
.annual-art.is-artist::before,
.annual-art.is-artist::after {
  background: none;
  transform: scale(1.1);
}
.annual-art.is-artist::after {
  transform: scale(1.22);
  opacity: 0.4;
}
.annual-dot {
  width: 7px;
  height: 7px;
  opacity: 0.4;
}
.annual-dot.is-active {
  opacity: 1;
  transform: scale(1.45);
}
@media (max-aspect-ratio: 1/1) {
  .annual-page:has(.annual-art) {
    flex-direction: column;
    text-align: center;
    gap: 5vh;
  }
  .annual-detail {
    max-width: 90vw;
  }
  .annual-art {
    width: min(52vw, 32vh);
  }
}
@media (max-height: 580px) {
  .annual-page {
    gap: 8px;
    padding: 4px 0;
  }
  .annual-page[data-chapter="summary"] {
    gap: 5px;
  }
  .annual header,
  .annual footer {
    padding-block: 8px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  html:not([data-reduced-motion]) .annual {
    --enter: annual-rise 420ms cubic-bezier(0.2, 0.7, 0.15, 1) both;
    --fade: opacity 440ms ease;
    --shift: transform 560ms cubic-bezier(0.2, 0.7, 0.15, 1);
    --drift: annual-drift 10s ease-in-out both;
    --grow: annual-grow 480ms cubic-bezier(0.16, 0.8, 0.2, 1) backwards;
    --reveal: annual-reveal 540ms cubic-bezier(0.2, 0.7, 0.15, 1) both;
  }
}
.annual-page {
  animation: var(--enter);
  --offset: 5vw;
}
.annual-page.is-back {
  --offset: -5vw;
}
.annual-year,
.annual-number,
.annual-art,
.annual-season-song,
.annual-time {
  animation: var(--reveal);
}
.annual-bar {
  animation: var(--grow);
}
.annual-dot,
.annual-horizon {
  transition: var(--shift), var(--fade);
}
.annual-sky:not([data-season]) {
  animation: var(--drift);
}
.annual-sky {
  opacity: 0;
  transition: var(--fade);
}
.annual-sky.is-current {
  opacity: 1;
}
@starting-style {
  .annual-sky.is-current {
    opacity: 0;
  }
}
html[data-theme-visibility="hidden"] .annual-sky,
.annual-sky:not(.is-current),
html .annual-sky:not(.is-current) .annual-season :is(.fragment, .waves) {
  animation-play-state: paused;
}
@keyframes annual-rise {
  from {
    opacity: 0.24;
    transform: translateX(var(--offset));
  }
}
@keyframes annual-reveal {
  from {
    opacity: 0.3;
    transform: translateY(20px) scale(0.91);
  }
}
@keyframes annual-grow {
  from {
    transform: scaleY(0);
  }
}
@keyframes annual-drift {
  from {
    transform: translate(-3%, 3%);
  }
  to {
    transform: translate(3%, -3%);
  }
}
</style>
