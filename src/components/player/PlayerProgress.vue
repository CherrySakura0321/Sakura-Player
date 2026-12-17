<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { useSongHighlightStore } from "@/stores/songHighlight";
import { useProgressLyric } from "@/composables/useProgressLyric";
import * as player from "@/core/player";

const props = withDefaults(
  defineProps<{
    cover?: boolean;
    thumbSize?: number;
    trackHeight?: number;
    hoverTrackHeight?: number;
    hideThumb?: boolean;
  }>(),
  { cover: false, thumbSize: 12, trackHeight: 3 },
);

const status = useStatusStore();
const settings = useSettingsStore();
const highlight = useSongHighlightStore();
const { formatTooltip, snapToNearestLyric } = useProgressLyric();

/** 是否在进度条上展示高潮标记与脉冲效果 */
const showHighlightMarks = computed(
  () => highlight.enabled && settings.player.showSongHighlightMarks && status.duration > 0,
);

/** 根据最大轨道高度选用胶囊顶部高光样式 */
const isThickTrack = computed(
  () => Math.max(props.trackHeight, props.hoverTrackHeight ?? props.trackHeight) >= 6,
);

/** 去重近距离重叠起点，避免双平台标注在同一位置叠出双倍粗细 */
const startMarkers = computed(() => {
  const duration = status.duration;
  if (!showHighlightMarks.value || duration <= 0) return [];
  const dedupeGapMs = Math.min(2000, duration * 0.008);
  const markers: number[] = [];
  for (const segment of highlight.segments) {
    if (markers.some((prev) => Math.abs(prev - segment.startMs) <= dedupeGapMs)) continue;
    markers.push(segment.startMs);
  }
  return markers;
});

/**
 * 计算当前值（含手动拖拽实时位置）下激活的高潮脉冲裁剪区域
 * 仅在当前仍处于高潮区间内时生效，并以已越过的最右侧标记作为起点；高潮结束后恢复普通进度条
 * @param value - 滑块当前毫秒位置
 * @returns 单元素裁剪字符串数组（未激活时为空数组）
 */
const getActivePulseClips = (value: number): string[] => {
  const duration = status.duration;
  if (!showHighlightMarks.value || duration <= 0) return [];
  const inActiveSegment = highlight.segments.some((segment) => {
    const endMs = segment.endMs ?? duration;
    if (value < segment.startMs) return false;
    return endMs >= duration ? value <= duration : value < endMs;
  });
  if (!inActiveSegment) return [];

  let rightmostStart: number | undefined;
  for (const startMs of startMarkers.value) {
    if (startMs <= value) rightmostStart = startMs;
  }
  if (rightmostStart === undefined || value <= rightmostStart) return [];

  const leftPct = ((rightmostStart / duration) * 100).toFixed(4);
  return [`inset(0 calc(100% - var(--s-slider-progress)) 0 ${leftPct}%)`];
};

/**
 * 计算高潮起点细线的水平定位样式，容器已裁剪在轨道内部，不超出进度条边界
 * @param startMs - 高潮起始时间（毫秒）
 * @returns 细线行内定位样式
 */
const markerStyle = (startMs: number) => {
  const percent = (startMs / status.duration) * 100;
  const translate = percent <= 0.5 ? "0 0" : percent >= 99.5 ? "-100% 0" : "-50% 0";
  return {
    left: `${percent}%`,
    translate,
  };
};

/**
 * 拖动播放进度时沿用歌词吸附设置
 * @param value - 用户拖动到的毫秒位置
 */
const onSeekDragEnd = (value: number): void => {
  void player.seek(snapToNearestLyric(value));
};
</script>

<template>
  <div class="player-progress relative min-w-0" :class="{ 'player-progress--cover': cover }">
    <SSlider
      :model-value="status.position"
      :glow="status.transitioning"
      :min="0"
      :max="status.duration"
      :step="100"
      :track-height="trackHeight"
      :hover-track-height="hoverTrackHeight"
      :thumb-size="thumbSize"
      :always-show-thumb="false"
      :hide-thumb="hideThumb"
      :show-popover="settings.player.showProgressTooltip"
      :cover="cover"
      @drag-end="onSeekDragEnd"
    >
      <template #popover="{ value }">{{ formatTooltip(value) }}</template>
      <template #fill-overlay="{ value, trackSize }">
        <template v-if="showHighlightMarks">
          <div
            v-for="(clipPath, index) in getActivePulseClips(value)"
            :key="index"
            data-highlight-pulse
            aria-hidden="true"
            class="player-progress-pulse absolute left-0 w-full top-1/2 -translate-y-1/2 rounded-full overflow-hidden pointer-events-none transition-[height] duration-280 ease-out"
            :class="{ 'player-progress-pulse--capsule': isThickTrack }"
            :style="{
              height: `${trackSize}px`,
              clipPath,
            }"
          >
            <div class="player-progress-pulse-spectrum absolute inset-y-0 left-0" />
            <div class="player-progress-pulse-wave absolute inset-y-0 left-0" />
            <div class="player-progress-pulse-sheen absolute inset-0" />
          </div>
        </template>
      </template>
      <template #track-overlay="{ trackSize }">
        <div
          v-if="showHighlightMarks"
          data-highlight-marks-track
          class="absolute left-0 w-full top-1/2 -translate-y-1/2 rounded-full overflow-hidden pointer-events-none transition-[height] duration-280 ease-out"
          :style="{ height: `${trackSize}px` }"
        >
          <span
            v-for="startMs in startMarkers"
            :key="`mark:${startMs}`"
            data-highlight-mark
            aria-hidden="true"
            class="player-progress-highlight-mark absolute inset-y-0 pointer-events-none"
            :class="{ 'player-progress-highlight-mark--capsule': trackSize >= 6 }"
            :style="markerStyle(startMs)"
          />
        </div>
      </template>
    </SSlider>
  </div>
</template>

<style scoped>
.player-progress {
  --hl-pulse-peak: 0.42;
  --hl-sheen-max: 0.22;
}

.dark .player-progress:not(.player-progress--cover),
.player-progress--cover {
  --hl-pulse-peak: 0.56;
  --hl-sheen-max: 0.28;
}

.player-progress-highlight-mark {
  width: 3.5px;
  box-sizing: border-box;
  background-color: rgb(255 255 255 / 0.98);
  border-inline: 1px solid rgb(0 0 0 / 0.88);
}

.player-progress-highlight-mark--capsule {
  box-shadow:
    inset 0 0.75px 0 rgb(0 0 0 / 0.75),
    inset 0 -0.75px 0 rgb(0 0 0 / 0.75);
}

.player-progress-pulse-spectrum,
.player-progress-pulse-wave {
  width: 200%;
  background-size: 50% 100%;
  background-repeat: repeat-x;
  transform: translate3d(-25%, 0, 0);
}

.player-progress-pulse-spectrum {
  background-image: linear-gradient(
    90deg,
    #4285f4 0%,
    #2ec4b6 18%,
    #34a853 34%,
    #fbbc05 52%,
    #ea4335 70%,
    #a142f4 86%,
    #4285f4 100%
  );
}

.player-progress-pulse-wave {
  background-image: linear-gradient(
    90deg,
    transparent 0%,
    rgb(255 255 255 / 0.08) 15%,
    rgb(255 255 255 / var(--hl-pulse-peak)) 28%,
    rgb(255 255 255 / 0.08) 41%,
    transparent 52%,
    rgb(255 255 255 / 0.06) 68%,
    rgb(255 255 255 / calc(var(--hl-pulse-peak) * 0.75)) 80%,
    rgb(255 255 255 / 0.06) 92%,
    transparent 100%
  );
}

.player-progress-pulse-sheen {
  opacity: 0.16;
  background: rgb(255 255 255 / var(--hl-sheen-max));
}

.player-progress-pulse--capsule .player-progress-pulse-sheen {
  background: linear-gradient(
    to bottom,
    rgb(255 255 255 / calc(var(--hl-sheen-max) * 1.1)),
    rgb(255 255 255 / calc(var(--hl-sheen-max) * 0.25)) 60%,
    transparent
  );
}

@media (prefers-reduced-motion: no-preference) {
  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-pulse-spectrum {
    animation: player-progress-pulse-flow 3.2s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-pulse-wave {
    animation: player-progress-pulse-flow 1.9s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-pulse-sheen {
    animation: player-progress-pulse-breath 1.4s ease-in-out infinite alternate;
  }
}

@media (forced-colors: active) {
  .player-progress-highlight-mark {
    forced-color-adjust: none;
    background-color: Canvas;
    border-color: CanvasText;
  }
}

@keyframes player-progress-pulse-flow {
  from {
    transform: translate3d(-50%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes player-progress-pulse-breath {
  from {
    opacity: 0.1;
  }
  to {
    opacity: 0.95;
  }
}
</style>
