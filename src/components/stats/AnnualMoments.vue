<script setup lang="ts">
import type { AnnualReport } from "@shared/types/stats";
import StatsCalendar from "./StatsCalendar.vue";

const props = defineProps<{ report: AnnualReport; chapter: string }>();
const { t, locale } = useI18n();
const peak = computed(() => Math.max(...props.report.hourly));
const hour = computed(() => props.report.hourly.indexOf(peak.value));
const nightCount = computed(() =>
  props.report.hourly.slice(0, 5).reduce((sum, count) => sum + count, 0),
);
const comparison = computed(() => {
  const { previous, artist, trackCount, listenedMs, through } = props.report;
  if (!previous) return [];
  return [previous, { trackCount, listenedMs, through, artist: artist?.artist.name }];
});

/**
 * 按当前语言显示日期
 * @param time - 毫秒时间戳
 * @param year - 是否显示年份
 * @returns 本地日期
 */
const date = (time: number, year = false) =>
  new Date(time).toLocaleDateString(locale.value, {
    year: year ? "numeric" : undefined,
    month: "short",
    day: "numeric",
  });

/**
 * 用实际时长显示小时和分钟
 * @param ms - 听歌时长
 * @returns 时长文字
 */
const duration = (ms: number) =>
  ms < 60000
    ? t("stats.annual.less")
    : ms < 3600000
      ? t("stats.annual.shortDuration", Math.floor(ms / 60000))
      : t("stats.annual.duration", {
          hour: Math.floor(ms / 3600000),
          minute: Math.floor(ms / 60000) % 60,
        });
</script>
<template>
  <h2 class="text-xl font-semibold">{{ t("stats.annual." + chapter) }}</h2>
  <template v-if="chapter === 'habits'">
    <strong class="text-3xl">
      {{ t("stats.annual.peak", { hour: String(hour).padStart(2, "0"), count: peak }) }}
    </strong>
    <div class="grid grid-cols-24 gap-1 w-full h-[23vh]">
      <div
        v-for="(value, h) in report.hourly"
        :key="h"
        class="flex flex-col justify-end items-center gap-1 text-xs tabular-nums"
        :aria-label="h + ':00 · ' + t('stats.plays', value)"
      >
        <span v-if="value">{{ value }}</span>
        <span
          class="annual-bar w-1/2 bg-primary rounded-full"
          :class="peak === value ? '' : 'opacity-40'"
          :style="{ height: (value / peak) * 74 + '%', animationDelay: h * 12 + 'ms' }"
        />
        <span>{{ String(h).padStart(2, "0") }}</span>
      </div>
    </div>
    <p class="text-lg">{{ t("stats.annual.late") }} · {{ t("stats.plays", nightCount) }}</p>
    <div v-if="report.night" class="flex gap-4 items-center text-xl font-semibold">
      <SImg :src="report.night.track.cover" class="size-16 rounded-xl shrink-0" />
      {{ report.night.track.title }} · {{ t("stats.plays", report.night.playCount) }}
    </div>
  </template>
  <template v-else-if="chapter === 'calendar'">
    <strong class="text-3xl">{{ t("stats.annual.streak", report.streak) }}</strong>
    <div class="w-full flex flex-col gap-3">
      <StatsCalendar :daily="report.daily" :through="report.through" :year="report.year" />
    </div>
    <template v-if="report.longest">
      <p class="text-lg">
        {{ t("stats.annual.longest", { date: date(report.longest.day) }) }} ·
        {{ duration(report.longest.listenedMs) }}
      </p>
      <div v-if="report.longest.song" class="flex gap-4 items-center text-xl font-semibold">
        <SImg :src="report.longest.song.track.cover" class="size-16 rounded-xl shrink-0" />
        {{ report.longest.song.track.title }} ·
        {{ t("stats.plays", report.longest.song.playCount) }}
      </div>
    </template>
  </template>
  <div v-else-if="chapter === 'favorites'" class="flex flex-col gap-7 max-w-full">
    <div
      v-for="(item, index) in report.favorites"
      :key="index"
      class="flex items-center gap-6 w-full text-left"
    >
      <SImg :src="item.track.cover" class="size-[min(15vh,18vw)] rounded-xl shrink-0" />
      <div class="space-y-2">
        <h3 class="text-2xl font-bold">{{ item.track.title }}</h3>
        <p v-if="item.loop">
          {{ t("stats.annual.loop", { date: date(item.loop.day), count: item.loop.plays }) }}
        </p>
        <p v-if="item.months">{{ t("stats.annual.months", item.months) }}</p>
        <template v-if="item.reunion">
          <p>
            {{
              t(
                "stats.annual.reunion",
                Math.floor((item.reunion.to - item.reunion.from) / 86400000),
              )
            }}
          </p>
          <p class="text-on-surface-variant">
            {{ date(item.reunion.from, true) }} → {{ date(item.reunion.to, true) }}
          </p>
        </template>
      </div>
    </div>
  </div>
  <template v-else-if="chapter === 'discoveries'">
    <p class="text-lg">{{ t("stats.annual.recorded") }}</p>
    <div class="grid grid-cols-2 gap-6 w-full">
      <div
        v-for="(example, i) in [report.discoveries.song, report.discoveries.artist]"
        :key="i"
        class="flex flex-col items-center gap-5"
      >
        <strong class="text-3xl">
          {{
            i
              ? t("stats.annual.newArtists", report.discoveries.artists)
              : t("stats.annual.newTracks", report.discoveries.songs)
          }}
        </strong>
        <template v-if="example">
          <SImg
            :src="example.track.cover"
            class="size-[min(26vh,23vw)]"
            :class="i ? 'rounded-full' : 'rounded-2xl'"
          />
          <h3 class="text-2xl font-semibold">
            {{ i ? report.discoveries.artist?.artist.name : example.track.title }}
          </h3>
        </template>
      </div>
    </div>
  </template>
  <template v-else-if="chapter === 'changes'">
    <div class="grid grid-cols-2 gap-8 w-full">
      <div v-for="item in comparison" :key="item.through" class="flex flex-col gap-3">
        <strong class="annual-summary-number">{{ new Date(item.through).getFullYear() }}</strong>
        <p>{{ t("stats.annual.sinceJan", { date: date(item.through) }) }}</p>
        <span class="mt-3">{{ t("stats.annual.time") }}</span>
        <strong class="text-2xl">{{ duration(item.listenedMs) }}</strong>
        <strong class="text-2xl">{{ t("stats.annual.newTracks", item.trackCount) }}</strong>
        <span class="mt-3">{{ t("stats.annual.preferred") }}</span>
        <strong class="text-2xl">{{ item.artist || t("stats.annual.missing") }}</strong>
      </div>
    </div>
  </template>
</template>
