<script setup lang="ts">
import HighlightEffectLayer from "@/components/player/HighlightEffectLayer.vue";
import { getBassPulse } from "@/services/audioFeatures";
import { acquireFft, releaseFft } from "@/services/fftCapture";
import { getFftFrame } from "@/services/playback";
import { useSettingsStore } from "@/stores/settings";
import { useStatusStore } from "@/stores/status";

const MARK_LEFT_PERCENT = "32";
const PROGRESS_PERCENT = "74%";
const BASS_ATTACK = 0.48;
const BASS_DECAY = 0.14;

const { t } = useI18n();
const settings = useSettingsStore();
const status = useStatusStore();

const previewRootRef = ref<HTMLElement>();
const documentVisibility = useDocumentVisibility();

const activeEffect = computed(() => settings.player.songHighlightEffect ?? "none");
const colorPreset = computed(() => settings.player.songHighlightColorPreset ?? "theme");
const customPrimary = computed(() => settings.player.songHighlightCustomColor ?? "#4285f4");
const customSecondary = computed(
  () => settings.player.songHighlightCustomSecondaryColor ?? "#a142f4",
);
const isVisible = computed(() => documentVisibility.value === "visible");
const isBeatActive = computed(
  () => activeEffect.value === "beat" && isVisible.value && !settings.reducedMotion,
);

let smoothedPulse = 0;
let lastFftFrame: readonly [number[], number[]] = [[], []];
let fftAcquired = false;

/** 更新预览条律动能量，正在播放时优先读取实时 FFT，未播放时提供柔和示例节拍 */
const updatePreviewBeat = (timestamp: number): void => {
  let targetPulse = 0;
  if (status.isPlaying) {
    const data = getFftFrame();
    if (data && data[0].length > 0 && data !== lastFftFrame) {
      lastFftFrame = data;
      targetPulse = getBassPulse(data);
    } else {
      targetPulse = smoothedPulse;
    }
  } else {
    const phase = (timestamp * 0.0042) % (Math.PI * 2);
    const wave = Math.max(0, Math.sin(phase));
    targetPulse = Math.pow(wave, 2.4) * 0.88;
  }

  const smoothFactor = targetPulse > smoothedPulse ? BASS_ATTACK : BASS_DECAY;
  smoothedPulse += smoothFactor * (targetPulse - smoothedPulse);
  previewRootRef.value?.style.setProperty("--hl-beat", smoothedPulse.toFixed(3));
};

const { resume: resumeBeatPreview, pause: pauseBeatPreview } = useRafFn(
  ({ timestamp }) => updatePreviewBeat(timestamp),
  { immediate: false },
);

/** 释放预览条持有的 FFT 订阅并复位能量值 */
const stopPreviewBeat = (): void => {
  pauseBeatPreview();
  if (fftAcquired) {
    releaseFft();
    fftAcquired = false;
  }
  smoothedPulse = 0;
  lastFftFrame = [[], []];
  previewRootRef.value?.style.setProperty("--hl-beat", "0");
};

watch(
  [isBeatActive, () => status.isPlaying],
  ([active, playing]) => {
    if (!active) {
      stopPreviewBeat();
      return;
    }
    if (playing && !fftAcquired) {
      acquireFft();
      fftAcquired = true;
    } else if (!playing && fftAcquired) {
      releaseFft();
      fftAcquired = false;
    }
    resumeBeatPreview();
  },
  { immediate: true },
);

onBeforeUnmount(stopPreviewBeat);
</script>

<template>
  <div
    ref="previewRootRef"
    data-highlight-preview
    class="rounded-xl bg-surface-panel border border-solid border-outline-variant/15 px-4 py-3.5"
  >
    <div class="flex items-center justify-between gap-3 mb-3">
      <span class="text-sm font-medium text-on-surface">
        {{ t("settings.songHighlightPreview.label") }}
      </span>
      <span class="text-xs text-on-surface-variant/70">
        {{ t("settings.songHighlightPreview.hint") }}
      </span>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      <!-- 常规 3px 细条预览 -->
      <div class="flex flex-col gap-2 rounded-lg bg-surface-variant/35 px-3.5 py-3">
        <span class="text-xs text-on-surface-variant/75">
          {{ t("settings.songHighlightPreview.regular") }}
        </span>
        <div
          class="relative flex items-center h-4"
          :style="{ '--s-slider-progress': PROGRESS_PERCENT }"
        >
          <div class="absolute inset-x-0 h-[3px] rounded-full bg-on-surface/12" />
          <div
            class="absolute inset-x-0 h-[3px] rounded-full bg-primary"
            :style="{ clipPath: `inset(0 calc(100% - ${PROGRESS_PERCENT}) 0 0)` }"
          />
          <div class="absolute inset-0 pointer-events-none">
            <HighlightEffectLayer
              :effect="activeEffect"
              :color-preset="colorPreset"
              :custom-primary="customPrimary"
              :custom-secondary="customSecondary"
              :track-size="3"
              :left-percent="MARK_LEFT_PERCENT"
              :right-percent-var="PROGRESS_PERCENT"
            />
          </div>
          <div class="absolute inset-x-0 h-[3px] rounded-full overflow-hidden pointer-events-none">
            <span
              aria-hidden="true"
              class="preview-highlight-mark absolute inset-y-0"
              :style="{ left: `${MARK_LEFT_PERCENT}%`, translate: '-50% 0' }"
            />
          </div>
          <div
            class="absolute size-2.5 rounded-full bg-primary shadow-sm -translate-x-1/2 pointer-events-none"
            :style="{ left: PROGRESS_PERCENT }"
          />
        </div>
      </div>

      <!-- 全屏封面 12px 胶囊预览 -->
      <div
        class="flex flex-col gap-2 rounded-lg px-3.5 py-3 bg-[#1d1c24] text-white/85"
        style="--s-cover: 239 239 239"
      >
        <span class="text-xs text-white/65">
          {{ t("settings.songHighlightPreview.capsule") }}
        </span>
        <div
          class="relative flex items-center h-4"
          :style="{ '--s-slider-progress': PROGRESS_PERCENT }"
        >
          <div class="absolute inset-x-0 h-3 rounded-full bg-white/25" />
          <div
            class="absolute inset-x-0 h-3 rounded-full bg-white"
            :style="{ clipPath: `inset(0 calc(100% - ${PROGRESS_PERCENT}) 0 0)` }"
          />
          <div class="absolute inset-0 pointer-events-none">
            <HighlightEffectLayer
              :effect="activeEffect"
              :color-preset="colorPreset"
              :custom-primary="customPrimary"
              :custom-secondary="customSecondary"
              cover
              is-thick-track
              :track-size="12"
              :left-percent="MARK_LEFT_PERCENT"
              :right-percent-var="PROGRESS_PERCENT"
            />
          </div>
          <div class="absolute inset-x-0 h-3 rounded-full overflow-hidden pointer-events-none">
            <span
              aria-hidden="true"
              class="preview-highlight-mark preview-highlight-mark--capsule absolute inset-y-0"
              :style="{ left: `${MARK_LEFT_PERCENT}%`, translate: '-50% 0' }"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview-highlight-mark {
  width: 3.5px;
  box-sizing: border-box;
  border-radius: 9999px;
  background-color: rgb(255 255 255 / 0.98);
  border-inline: 1px solid rgb(0 0 0 / 0.88);
}

.preview-highlight-mark--capsule {
  box-shadow:
    inset 0 0.75px 0 rgb(0 0 0 / 0.75),
    inset 0 -0.75px 0 rgb(0 0 0 / 0.75);
}
</style>
