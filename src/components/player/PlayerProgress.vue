<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { useSongHighlightStore } from "@/stores/songHighlight";
import { useProgressLyric } from "@/composables/useProgressLyric";
import { getBassPulse } from "@/services/audioFeatures";
import { acquireFft, releaseFft } from "@/services/fftCapture";
import { getFftFrame } from "@/services/playback";
import { materialKey } from "@/themes/material";
import { fullPlayerContextKey } from "@/components/player/FullPlayer/context";
import * as player from "@/core/player";
import HighlightEffectLayer from "./HighlightEffectLayer.vue";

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

const BASS_ATTACK = 0.48;
const BASS_DECAY = 0.14;

const status = useStatusStore();
const settings = useSettingsStore();
const highlight = useSongHighlightStore();
const { formatTooltip, snapToNearestLyric } = useProgressLyric();

const progressRootRef = ref<HTMLElement>();
const documentVisibility = useDocumentVisibility();
const themeMaterial = inject(materialKey, undefined);
const fullPlayer = inject(fullPlayerContextKey, null);

/** 是否拖拽中及拖拽临时毫秒位置（用于律动脉冲提前响应） */
const isDragging = ref(false);
const dragPreviewValue = ref<number | null>(null);

/** 是否正在播放 */
const isPlaying = computed(() => (status.state !== undefined ? status.state === "playing" : true));

/** 当前进度条所在界面是否处于可见且活跃状态 */
const isSurfaceVisible = computed(() => {
  if (documentVisibility.value !== "visible") return false;
  if (themeMaterial && !themeMaterial.value.visible) return false;
  if (fullPlayer) return fullPlayer.contentActive.value;
  if (status.isPlayerExpanded === true) return false;
  return true;
});

/** 是否在进度条上展示高潮标记 */
const showHighlightMarks = computed(
  () => highlight.enabled && settings.player.showSongHighlightMarks && status.duration > 0,
);

/** 当前启用的高潮反馈特效 */
const activeEffect = computed(() => settings.player.songHighlightEffect ?? "none");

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
 * 计算当前值（含手动拖拽实时位置）下激活的高潮区间左边界百分比
 * 仅在开启特效且仍处于高潮区间内时生效，并以已越过的最右侧标记作为起点；高潮结束后恢复普通进度条
 * @param value - 滑块当前毫秒位置
 * @returns 单元素左边界百分比数组（未激活或无特效时为空数组）
 */
const getActivePulseLeftPercents = (value: number): string[] => {
  const duration = status.duration;
  if (!showHighlightMarks.value || activeEffect.value === "none" || duration <= 0) return [];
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

  return [((rightmostStart / duration) * 100).toFixed(4)];
};

/** 律动脉冲采样状态 */
let smoothedPulse = 0;
let lastFftFrame: readonly [number[], number[]] = [[], []];
let fftAcquired = false;

/** 从最新 FFT 帧读取低频能量并写入 CSS 变量，绕开 Vue 响应式 */
const updateBeatLevel = (): void => {
  const data = getFftFrame();
  if (!data || data[0].length === 0 || data === lastFftFrame) return;
  lastFftFrame = data;
  const pulse = getBassPulse(data);
  const smoothFactor = pulse > smoothedPulse ? BASS_ATTACK : BASS_DECAY;
  smoothedPulse += smoothFactor * (pulse - smoothedPulse);
  progressRootRef.value?.style.setProperty("--hl-beat", smoothedPulse.toFixed(3));
};

const { resume: resumeBeatLoop, pause: pauseBeatLoop } = useRafFn(updateBeatLevel, {
  immediate: false,
});

/**
 * 停止律动 FFT 采样
 * @param reset - 是否同时归零能量值（暂停态保留当前亮度，退出高潮或关闭特效时归零）
 */
const stopBeatSampling = (reset: boolean): void => {
  pauseBeatLoop();
  if (fftAcquired) {
    releaseFft();
    fftAcquired = false;
  }
  if (reset) {
    smoothedPulse = 0;
    lastFftFrame = [[], []];
    progressRootRef.value?.style.setProperty("--hl-beat", "0");
  }
};

/** 当前是否处于高潮脉冲激活状态（用于控制 FFT 采样） */
const hasActivePulse = computed(
  () => getActivePulseLeftPercents(dragPreviewValue.value ?? status.position).length > 0,
);

/** 仅在律动脉冲生效、处于高潮段、正在播放且画面可见且未减弱动效时订阅 FFT */
const shouldSampleBeat = computed(
  () =>
    activeEffect.value === "beat" &&
    hasActivePulse.value &&
    isPlaying.value &&
    isSurfaceVisible.value &&
    !settings.reducedMotion,
);

watch(
  shouldSampleBeat,
  (active) => {
    if (active) {
      if (!fftAcquired) {
        acquireFft();
        fftAcquired = true;
      }
      resumeBeatLoop();
      return;
    }
    const keepCurrentFrame =
      activeEffect.value === "beat" && hasActivePulse.value && !isPlaying.value;
    stopBeatSampling(!keepCurrentFrame);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  stopBeatSampling(true);
});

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

/** 同步拖拽中的预览进度以支持律动脉冲即时响应 */
const onSeekDragStart = (value: number): void => {
  isDragging.value = true;
  dragPreviewValue.value = value;
};

/** 更新拖拽中预览进度 */
const onSeekChange = (value: number): void => {
  if (isDragging.value) dragPreviewValue.value = value;
};

/**
 * 拖动播放进度时沿用歌词吸附设置
 * @param value - 用户拖动到的毫秒位置
 */
const onSeekDragEnd = (value: number): void => {
  isDragging.value = false;
  dragPreviewValue.value = null;
  void player.seek(snapToNearestLyric(value));
};
</script>

<template>
  <div
    ref="progressRootRef"
    class="player-progress relative min-w-0"
    :class="{ 'player-progress--cover': cover }"
  >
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
      @drag-start="onSeekDragStart"
      @change="onSeekChange"
      @drag-end="onSeekDragEnd"
    >
      <template #popover="{ value }">{{ formatTooltip(value) }}</template>
      <template #fill-overlay="{ value, trackSize }">
        <template v-if="showHighlightMarks && activeEffect !== 'none'">
          <HighlightEffectLayer
            v-for="(leftPercent, index) in getActivePulseLeftPercents(value)"
            :key="index"
            :effect="activeEffect"
            :color-preset="settings.player.songHighlightColorPreset ?? 'theme'"
            :custom-primary="settings.player.songHighlightCustomColor ?? '#4285f4'"
            :custom-secondary="settings.player.songHighlightCustomSecondaryColor ?? '#a142f4'"
            :cover="cover"
            :track-size="trackSize"
            :is-thick-track="isThickTrack"
            :left-percent="leftPercent"
            :paused="!isPlaying"
          />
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
.player-progress-highlight-mark {
  width: 3.5px;
  box-sizing: border-box;
  border-radius: 9999px;
  background-color: rgb(255 255 255 / 0.98);
  border-inline: 1px solid rgb(0 0 0 / 0.88);
}

.player-progress-highlight-mark--capsule {
  box-shadow:
    inset 0 0.75px 0 rgb(0 0 0 / 0.75),
    inset 0 -0.75px 0 rgb(0 0 0 / 0.75);
}

@media (forced-colors: active) {
  .player-progress-highlight-mark {
    forced-color-adjust: none;
    background-color: Canvas;
    border-color: CanvasText;
  }
}
</style>
