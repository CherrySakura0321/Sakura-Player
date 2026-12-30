<script setup lang="ts">
import type { Component } from "vue";
import type { PlayerLayout } from "@/types/settings";
import { defaultSystemConfig } from "@shared/defaults/settings";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { resolvePlayerLayout } from "@/themes/registry";
import { materialKey } from "@/themes/material";
import { useImmersiveMode } from "@/composables/useImmersiveMode";
import {
  fullPlayerReady,
  playerTransitionActive,
  switchPlayerLayout,
} from "@/services/playerTransition";
import { fullPlayerContextKey } from "./context";
import ClassicLayout from "./layouts/standard/ClassicLayout.vue";
import FullCoverLayout from "./layouts/standard/FullCoverLayout.vue";
import FullLyricLayout from "./layouts/standard/FullLyricLayout.vue";
import AppleLayout from "./layouts/apple/AppleLayout.vue";
import CompanionDanmaku from "./shared/CompanionDanmaku.vue";

/** 布局设置与布局组件的对应关系 */
const LAYOUTS: Partial<Record<string, Component>> & Record<PlayerLayout, Component> = {
  classic: ClassicLayout,
  fullCover: FullCoverLayout,
  fullLyric: FullLyricLayout,
  apple: AppleLayout,
};

const status = useStatusStore();
const settings = useSettingsStore();
const theme = useThemeStore();
const { isPlaying, isPlayerExpanded } = storeToRefs(status);

const lyricMounted = ref(false);
const lyricReady = ref(false);
const contentPrepared = ref(false);
const playerVisible = ref(false);
const visualizerMounted = ref(false);
let visualizerIdle = 0;
let contentFrame = 0;
const documentVisibility = useDocumentVisibility();
const themeMaterial = inject(materialKey);
const visibility = computed(
  () => themeMaterial?.value.visible ?? documentVisibility.value === "visible",
);

const danmakuActive = computed(
  () =>
    isPlayerExpanded.value &&
    visibility.value &&
    settings.system.companion.enabled &&
    settings.system.companion.danmaku,
);
const danmakuLanes = computed(() => {
  if (settings.reducedMotion) return 1;
  const lanes = settings.system.companion.danmakuLanes;
  return Number.isFinite(lanes)
    ? Math.max(1, Math.min(3, Math.round(lanes)))
    : defaultSystemConfig.companion.danmakuLanes;
});

const contentActive = computed(
  () => isPlayerExpanded.value && contentPrepared.value && visibility.value,
);

/** 实际渲染的布局，与设置解耦以便在切换前截取旧快照 */
const selectedLayout = computed(() => {
  const id = resolvePlayerLayout(theme.themeId, theme.options, settings.player.layout);
  return LAYOUTS[id] ?? theme.definition.player?.component ?? ClassicLayout;
});
const layout = shallowRef(selectedLayout.value);
watch(selectedLayout, (value) => switchPlayerLayout(() => (layout.value = value)), {
  flush: "sync",
});

/** 普通展开在歌词首帧就绪后空闲时启动 WebGL */
const scheduleVisualizers = (): void => {
  if (visualizerIdle || visualizerMounted.value || !isPlayerExpanded.value || !visibility.value)
    return;
  visualizerIdle = requestIdleCallback(
    () => {
      visualizerIdle = 0;
      if (isPlayerExpanded.value && visibility.value) {
        visualizerMounted.value = true;
      }
    },
    { timeout: 500 },
  );
};

/** 歌词完成首次布局后安排可视化初始化 */
const onLyricReady = (): void => {
  if (!isPlayerExpanded.value) return;
  lyricReady.value = true;
  scheduleVisualizers();
};

watch(visibility, (value) => {
  if (value && lyricReady.value) scheduleVisualizers();
});

/** 每次展开只初始化一次歌词，复用已挂载内容处理快速收起再展开 */
const preparePlayerContent = (): void => {
  if (contentPrepared.value) return;
  contentPrepared.value = true;
  lyricMounted.value = true;
  nextTick(() => {
    if (isPlayerExpanded.value && lyricReady.value) scheduleVisualizers();
  });
};

/** 共享封面开始移动后先启动流动背景，再挂载歌词，错开 WebGL 初始化与逐字排版 */
const onBeforeEnter = (): void => {
  playerVisible.value = true;
  contentPrepared.value = false;
  if (!playerTransitionActive.value) return;
  contentFrame = requestAnimationFrame(() => {
    const cover = document
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation && animation.animationName === "player-cover-radius",
      );
    /** 使用快照动画自身的时间轴，取消或跳过时直接准备内容 */
    const prepareDuringTransition = (): void => {
      if (!isPlayerExpanded.value) return;
      const progress = cover?.effect?.getComputedTiming().progress;
      if (cover?.playState === "running" && progress != null && progress < 0.5) {
        // Liquid 缓动在时间轴 40% 时已走过九成距离，避开缩放最快的几帧
        if (
          progress >= 0.4 &&
          !visualizerMounted.value &&
          settings.player.playerBgType === "animation" &&
          visibility.value
        )
          visualizerMounted.value = true;
        contentFrame = requestAnimationFrame(prepareDuringTransition);
        return;
      }
      preparePlayerContent();
      visualizerMounted.value = visibility.value;
    };
    prepareDuringTransition();
  });
};

/** 非共享过渡沿用动画结束后加载的时机 */
const onAfterEnter = (): void => {
  if (!isPlayerExpanded.value || playerTransitionActive.value) return;
  preparePlayerContent();
};

/** 收起前取消可视化初始化，歌词随 contentActive 冻结 */
const onBeforeLeave = (): void => {
  cancelAnimationFrame(contentFrame);
  cancelIdleCallback(visualizerIdle);
  visualizerIdle = 0;
};

/** 收起结束后卸载歌词与可视化 */
const onAfterLeave = (): void => {
  playerVisible.value = false;
  lyricMounted.value = false;
  lyricReady.value = false;
  visualizerMounted.value = false;
};

onBeforeUnmount(() => {
  cancelAnimationFrame(contentFrame);
  cancelIdleCallback(visualizerIdle);
});

const {
  immersive,
  onPlayerMouseEnter,
  onPlayerMouseLeave,
  onMainMove,
  onBarEnter,
  onBarLeave,
  onBarFocusChange,
  controlMenuOpen,
  setControlMenuOpen,
} = useImmersiveMode(isPlayerExpanded);

provide(fullPlayerContextKey, {
  immersive,
  lyricMounted,
  contentActive,
  onLyricReady,
  onBarEnter,
  onBarLeave,
  controlMenuOpen,
  setControlMenuOpen,
});
</script>

<template>
  <Teleport to="body">
    <Transition
      appear
      :css="!playerTransitionActive"
      v-bind="theme.definition.motion.player"
      @after-enter="onAfterEnter"
      @before-enter="onBeforeEnter"
      @before-leave="onBeforeLeave"
      @after-leave="onAfterLeave"
    >
      <div
        v-show="isPlayerExpanded"
        class="player-panel fixed inset-0 z-200 overflow-hidden text-cover"
        :class="immersive ? 'cursor-none [&_*]:!cursor-none' : ''"
        :style="{
          '--lp-color': 'rgb(var(--s-cover))',
          '--danmaku-bottom': danmakuActive ? 3.5 + 1.5 * danmakuLanes + 'rem' : undefined,
        }"
        @mouseenter="onPlayerMouseEnter"
        @mousemove="onMainMove"
        @mouseleave="onPlayerMouseLeave"
        @focusin="onBarFocusChange"
        @focusout="onBarFocusChange"
      >
        <PlayerBackground
          :visible="playerVisible"
          :active="visualizerMounted"
          :suspended="!visibility"
        />
        <BottomSpectrum
          v-if="
            isPlayerExpanded &&
            contentPrepared &&
            visualizerMounted &&
            visibility &&
            settings.player.enableSpectrum &&
            !settings.reducedMotion
          "
          :show="isPlaying && immersive"
        />
        <component :is="layout" @vue:mounted="fullPlayerReady = true" />
        <CompanionDanmaku
          v-if="danmakuActive"
          :lanes="danmakuLanes"
          :seconds="settings.system.companion.danmakuSeconds"
          :reduced-motion="settings.reducedMotion"
        />
      </div>
    </Transition>
  </Teleport>
</template>
