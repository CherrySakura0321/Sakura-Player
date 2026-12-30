<script setup lang="ts">
import type { DailyPlayStats } from "@shared/types/stats";
const props = defineProps<{ daily: DailyPlayStats[]; year?: number; through?: number }>();
const { t, locale } = useI18n();
interface HeatCell {
  day: string;
  playCount: number;
  date: Date;
}

/**
 * 日期格式化为 YYYY-MM-DD
 * @param value - 月或日数字
 * @returns 两位数补零字符串
 */
const pad2 = (value: number): string => String(value).padStart(2, "0");
/**
 * 生成与播放记录匹配的本地日期
 * @param d - 本地日期
 * @returns 年月日键
 */
const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** 按周排列的日期网格，报告按本地自然年展开 */
const heatWeeks = computed<(HeatCell | null)[][]>(() => {
  const map = new Map(props.daily.map((item) => [item.day, item.playCount]));
  const today = new Date(props.through ?? Date.now());
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  if (props.year) start.setFullYear(props.year, 0, 1);
  else start.setDate(start.getDate() - 89);
  const lead = start.getDay();
  const weeks: (HeatCell | null)[][] = [];
  let week: (HeatCell | null)[] = [];
  const end = props.year ? new Date(props.year, 11, 31) : today;
  const total = lead + Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  for (let i = 0; i < total; i++) {
    if (i < lead) {
      week.push(null);
    } else {
      const date = new Date(start);
      date.setDate(start.getDate() + (i - lead));
      const key = dayKey(date);
      week.push(date > today ? null : { day: key, playCount: map.get(key) ?? 0, date });
    }
    if (week.length === 7 || i === total - 1) {
      weeks.push(week);
      week = [];
    }
  }
  return weeks;
});

const maxDayPlays = computed(() => Math.max(0, ...props.daily.map((item) => item.playCount)));

/**
 * 按播放次数占峰值比例映射格子背景色
 * @param playCount - 播放次数
 * @returns 背景色样式
 */
const cellStyle = (playCount: number): Record<string, string> => {
  if (playCount === 0) return { backgroundColor: "rgb(var(--s-primary) / 0.06)" };
  const ratio = playCount / maxDayPlays.value;
  const alpha = 0.14 + ratio * 0.72;
  return { backgroundColor: `rgb(var(--s-primary) / ${alpha})` };
};

/** 每列顶部月份标签，月份变化处显示 */
const weekMonthLabels = computed<(string | null)[]>(() => {
  const fmt = new Intl.DateTimeFormat(locale.value, { month: "short" });
  let previous: string | null = null;
  return heatWeeks.value.map((week) => {
    const cell = week.find((item) => item !== null);
    const label = cell ? fmt.format(cell.date) : null;
    const show = label && label !== previous ? label : null;
    if (label) previous = label;
    return show;
  });
});

/** 左侧星期标签 */
const rowLabels = computed<string[]>(() => {
  const sunday = new Date(2024, 0, 7); // 2024-01-07 是周日
  const fmt = new Intl.DateTimeFormat(locale.value, { weekday: "short" });
  return Array.from({ length: 7 }, (_, dow) => {
    const date = new Date(sunday);
    date.setDate(sunday.getDate() + dow);
    return fmt.format(date);
  });
});

/**
 * 生成热力图格子的无障碍标签
 * @param cell - 格子数据，空占位为 null
 * @returns 日期 + 播放次数
 */
const dayLabel = (cell: HeatCell | null): string =>
  `${cell?.day ?? ""} · ${t("stats.plays", { count: cell?.playCount ?? 0 }, cell?.playCount ?? 0)}`;

/**
 * 取某列某行的播放次数
 * @param week - 周列数据
 * @param dow - 行号（1-7）
 * @returns 播放次数，空格子为 0
 */
const cellPlayCount = (week: (HeatCell | null)[], dow: number): number =>
  week[dow - 1]?.playCount ?? 0;
</script>
<template>
  <div class="mx-auto flex min-h-0 flex-1 items-center gap-2" :class="year ? 'w-full' : 'w-fit'">
    <div class="grid shrink-0 grid-rows-[1.25rem_repeat(7,13px)] gap-y-0.5">
      <div />
      <div
        v-for="(label, dow) in rowLabels"
        :key="dow"
        class="flex items-center justify-end whitespace-nowrap text-xs leading-none text-on-surface-variant/50"
      >
        {{ [1, 3, 5].includes(dow) ? label : "" }}
      </div>
    </div>

    <div
      class="grid gap-0.5"
      :class="year ? 'flex-1' : 'shrink-0'"
      :style="{
        gridTemplateColumns: `repeat(${heatWeeks.length}, ${year ? 'minmax(0,1fr)' : '13px'})`,
        gridTemplateRows: '1.25rem repeat(7, 13px)',
      }"
    >
      <div
        v-for="(label, weekIndex) in weekMonthLabels"
        :key="`m${weekIndex}`"
        class="whitespace-nowrap text-center text-xs leading-none text-on-surface-variant/50"
      >
        {{ label }}
      </div>
      <template v-for="dow in 7" :key="`r${dow}`">
        <div
          v-for="(week, weekIndex) in heatWeeks"
          :key="weekIndex"
          role="img"
          :aria-label="dayLabel(week[dow - 1])"
          :aria-hidden="!week[dow - 1]"
          class="h-full min-h-0 w-full rounded-[3px]"
          :class="week[dow - 1] ? 'cursor-default' : 'opacity-0'"
          :style="cellStyle(cellPlayCount(week, dow))"
        />
      </template>
    </div>
  </div>

  <div class="flex items-center justify-center gap-2 text-xs text-on-surface-variant/50">
    <span>{{ t("stats.less") }}</span>
    <div
      v-for="level in 5"
      :key="level"
      class="size-3 rounded-[3px]"
      :style="cellStyle(Math.round((level / 5) * maxDayPlays))"
    />
    <span>{{ t("stats.more") }}</span>
  </div>
</template>
