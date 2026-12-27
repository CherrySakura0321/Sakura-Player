<script setup lang="ts">
import type { SongHighlightColorPreset, SongHighlightEffect } from "@/types/settings";
import { buildHighlightPaletteVars } from "@/utils/songHighlightEffect";

const props = withDefaults(
  defineProps<{
    /** 特效样式 */
    effect: SongHighlightEffect;
    /** 配色方案 */
    colorPreset: SongHighlightColorPreset;
    /** 自定义主色 */
    customPrimary: string;
    /** 自定义辅色 */
    customSecondary: string;
    /** 是否处于封面模式 */
    cover?: boolean;
    /** 当前轨道高度（px） */
    trackSize: number;
    /** 是否采用胶囊顶部高光样式 */
    isThickTrack?: boolean;
    /** 激活区间左边界百分比（0-100 字符串） */
    leftPercent: string;
    /** 激活区间右边界 CSS 表达式 */
    rightPercentVar?: string;
    /** 是否处于暂停静止态 */
    paused?: boolean;
  }>(),
  {
    cover: false,
    isThickTrack: false,
    rightPercentVar: "var(--s-slider-progress)",
    paused: false,
  },
);

/** 根据当前配色方案与封面模式生成 CSS 变量 */
const paletteStyle = computed(() =>
  buildHighlightPaletteVars({
    preset: props.colorPreset,
    customPrimary: props.customPrimary,
    customSecondary: props.customSecondary,
    cover: props.cover,
  }),
);

/** 高潮区间右侧裁剪表达式 */
const clipPath = computed(
  () => `inset(0 calc(100% - ${props.rightPercentVar}) 0 ${props.leftPercent}%)`,
);

/** 激活片段局部容器定位样式（用于外发光与扫光宽度匹配） */
const segmentBoxStyle = computed(() => ({
  left: `${props.leftPercent}%`,
  width: `max(0px, calc(${props.rightPercentVar} - ${props.leftPercent}%))`,
}));

/** 是否展示外发光层 */
const hasGlow = computed(
  () => props.effect === "neon" || props.effect === "flow" || props.effect === "beat",
);
</script>

<template>
  <div
    v-if="effect !== 'none'"
    class="player-progress-effect absolute inset-0 pointer-events-none"
    :class="[
      `player-progress-effect--${effect}`,
      {
        'player-progress-effect--cover': cover,
        'player-progress-effect--capsule': isThickTrack,
      },
    ]"
    :data-highlight-effect="effect"
    :data-highlight-paused="paused ? 'true' : undefined"
    :style="paletteStyle"
  >
    <div
      v-if="hasGlow"
      data-highlight-glow
      aria-hidden="true"
      class="player-progress-glow-wrap absolute top-1/2 -translate-y-1/2 pointer-events-none transition-[height] duration-280 ease-out"
      :style="{ ...segmentBoxStyle, height: `${trackSize}px` }"
    >
      <div class="player-progress-glow-core absolute inset-0 rounded-full" />
    </div>

    <div
      data-highlight-pulse
      aria-hidden="true"
      class="player-progress-pulse absolute left-0 w-full top-1/2 -translate-y-1/2 rounded-full overflow-hidden pointer-events-none transition-[height] duration-280 ease-out"
      :class="[
        `player-progress-pulse--${effect}`,
        { 'player-progress-pulse--capsule': isThickTrack },
      ]"
      :style="{
        height: `${trackSize}px`,
        clipPath,
      }"
    >
      <template v-if="effect === 'flow'">
        <div class="player-progress-pulse-flow-bg absolute inset-y-0 left-0" />
        <div class="player-progress-pulse-wave absolute inset-y-0 left-0" />
        <div class="player-progress-pulse-sheen absolute inset-0" />
      </template>

      <template v-else-if="effect === 'shimmer'">
        <div class="player-progress-pulse-solid absolute inset-0" />
        <div
          class="player-progress-segment-box absolute inset-y-0 overflow-hidden"
          :style="segmentBoxStyle"
        >
          <div class="player-progress-pulse-sweep absolute inset-y-0 left-0" />
        </div>
        <div class="player-progress-pulse-sheen absolute inset-0" />
      </template>

      <template v-else-if="effect === 'neon'">
        <div class="player-progress-pulse-solid absolute inset-0" />
        <div class="player-progress-pulse-core absolute inset-0" />
        <div class="player-progress-pulse-sheen absolute inset-0" />
      </template>

      <template v-else-if="effect === 'wave'">
        <div class="player-progress-pulse-flow-bg absolute inset-y-0 left-0" />
        <div class="player-progress-pulse-wave absolute inset-y-0 left-0" />
        <div class="player-progress-pulse-wave-counter absolute inset-y-0 left-0" />
        <div class="player-progress-pulse-sheen absolute inset-0" />
      </template>

      <template v-else-if="effect === 'beat'">
        <div class="player-progress-pulse-solid absolute inset-0" />
        <div class="player-progress-pulse-beat-flash absolute inset-0" />
        <div class="player-progress-pulse-sheen absolute inset-0" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.player-progress-effect {
  --hl-pulse-peak: 0.42;
  --hl-sheen-max: 0.22;
}

.dark .player-progress-effect:not(.player-progress-effect--cover),
.player-progress-effect--cover {
  --hl-pulse-peak: 0.56;
  --hl-sheen-max: 0.28;
}

.player-progress-pulse-solid {
  background: var(--hl-base);
}

.player-progress-pulse-flow-bg,
.player-progress-pulse-wave,
.player-progress-pulse-wave-counter {
  width: 200%;
  background-size: 50% 100%;
  background-repeat: repeat-x;
  transform: translate3d(-25%, 0, 0);
}

.player-progress-pulse-flow-bg {
  background-image: var(--hl-gradient);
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

.player-progress-pulse-wave-counter {
  opacity: 0.7;
  background-image: linear-gradient(
    90deg,
    transparent 0%,
    rgb(255 255 255 / 0.05) 18%,
    rgb(255 255 255 / calc(var(--hl-pulse-peak) * 0.9)) 34%,
    transparent 50%,
    rgb(255 255 255 / 0.08) 72%,
    rgb(255 255 255 / calc(var(--hl-pulse-peak) * 0.65)) 86%,
    transparent 100%
  );
}

.player-progress-pulse-sweep {
  width: 56%;
  background: linear-gradient(
    105deg,
    transparent 12%,
    rgb(255 255 255 / 0.16) 36%,
    rgb(255 255 255 / 0.78) 50%,
    rgb(255 255 255 / 0.16) 64%,
    transparent 88%
  );
  transform: translate3d(-120%, 0, 0);
  opacity: 0.75;
}

.player-progress-pulse-core {
  background: linear-gradient(
    to bottom,
    transparent 15%,
    rgb(255 255 255 / 0.52) 50%,
    transparent 85%
  );
  opacity: 0.45;
}

.player-progress-pulse-beat-flash {
  background: linear-gradient(
    90deg,
    rgb(255 255 255 / 0.14) 0%,
    rgb(255 255 255 / 0.62) 50%,
    rgb(255 255 255 / 0.14) 100%
  );
  opacity: calc(0.08 + var(--hl-beat, 0) * 0.7);
}

.player-progress-pulse-sheen {
  opacity: 0.16;
  background: rgb(255 255 255 / var(--hl-sheen-max));
}

.player-progress-pulse--capsule .player-progress-pulse-sheen {
  opacity: 0.85;
  background: linear-gradient(
    to bottom,
    rgb(255 255 255 / calc(var(--hl-sheen-max) * 1.1)),
    rgb(255 255 255 / calc(var(--hl-sheen-max) * 0.25)) 60%,
    transparent
  );
}

.player-progress-glow-core {
  background: var(--hl-base);
  filter: blur(5px);
  opacity: 0.32;
  transform: scaleY(1.35);
  transform-origin: center;
}

.player-progress-effect--capsule .player-progress-glow-core {
  filter: blur(7px);
}

.player-progress-effect--neon .player-progress-glow-core {
  opacity: 0.65;
  transform: scaleY(1.65);
}

.player-progress-effect--beat .player-progress-glow-core {
  opacity: calc(0.22 + var(--hl-beat, 0) * 0.72);
  transform: scaleY(calc(1.25 + var(--hl-beat, 0) * 0.75));
  will-change: transform, opacity;
}

@media (prefers-reduced-motion: no-preference) {
  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--flow
    .player-progress-pulse-flow-bg {
    animation: player-progress-pulse-flow 2.8s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--flow
    .player-progress-pulse-wave {
    animation: player-progress-pulse-flow 1.9s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--flow
    .player-progress-pulse-sheen {
    animation: player-progress-pulse-breath 1.6s ease-in-out infinite alternate;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--flow
    .player-progress-glow-core {
    animation: player-progress-glow-subtle 2.2s ease-in-out infinite alternate;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--shimmer
    .player-progress-pulse-sweep {
    animation: player-progress-shimmer-sweep 2.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--neon
    .player-progress-glow-core {
    animation: player-progress-neon-glow 1.8s ease-in-out infinite alternate;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--neon
    .player-progress-pulse-core {
    animation: player-progress-pulse-breath 1.8s ease-in-out infinite alternate;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--wave
    .player-progress-pulse-flow-bg {
    animation: player-progress-pulse-flow 3.4s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--wave
    .player-progress-pulse-wave {
    animation: player-progress-pulse-flow 1.6s linear infinite;
  }

  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"])
    .player-progress-effect--wave
    .player-progress-pulse-wave-counter {
    animation: player-progress-pulse-flow 2.5s linear infinite reverse;
  }
}

.player-progress-effect[data-highlight-paused="true"] * {
  animation-play-state: paused !important;
}

@keyframes player-progress-pulse-flow {
  from {
    transform: translate3d(-50%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes player-progress-shimmer-sweep {
  0% {
    transform: translate3d(-120%, 0, 0);
  }
  70%,
  100% {
    transform: translate3d(260%, 0, 0);
  }
}

@keyframes player-progress-pulse-breath {
  from {
    opacity: 0.16;
  }
  to {
    opacity: 0.88;
  }
}

@keyframes player-progress-glow-subtle {
  from {
    opacity: 0.22;
  }
  to {
    opacity: 0.44;
  }
}

@keyframes player-progress-neon-glow {
  from {
    opacity: 0.42;
    transform: scaleY(1.45);
  }
  to {
    opacity: 0.92;
    transform: scaleY(1.85);
  }
}
</style>
