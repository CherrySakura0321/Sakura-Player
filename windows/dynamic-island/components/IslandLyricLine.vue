<script setup lang="ts">
import type { LyricLine } from "@shared/types/lyrics";
import { getWordSweepProgress } from "lyric-kit";
import {
  getNowPlayingCurrentMs,
  nowPlayingFrameKey,
} from "@windows/shared/composables/useNowPlayingSync";

const props = defineProps<{
  line: LyricLine;
  fontSize: number;
  fontWeight: number;
  wordByWord: boolean;
}>();

const frames = inject(nowPlayingFrameKey)!;
const wordRefs: HTMLSpanElement[] = [];
const lastProgress: number[] = [];

const lineStyle = computed(() => ({
  fontSize: `${props.fontSize}px`,
  fontWeight: props.fontWeight,
}));

/**
 * 绑定逐字节点，替换节点后重绘当前进度
 * @param el - 逐字节点或组件引用
 * @param index - 词在当前行中的下标
 */
const setWordRef = (el: Element | { $el?: Element } | null, index: number): void => {
  const target = el instanceof Element ? el : el?.$el;
  if (target === wordRefs[index]) return;
  delete lastProgress[index];
  if (target instanceof HTMLSpanElement) wordRefs[index] = target;
  else delete wordRefs[index];
};

/**
 * 只移动进度变化的字词背景，渐变宽度始终为 4 像素
 * @param currentMs - 播放时钟已叠加偏移的时间（毫秒）
 */
const renderFrame = (currentMs: number): void => {
  if (!props.wordByWord) return;
  const { words, startTime } = props.line;
  for (let i = 0; i < words.length; i++) {
    const el = wordRefs[i];
    if (!el) continue;
    const progress = getWordSweepProgress(words[i], startTime, currentMs);
    if (lastProgress[i] === progress) continue;
    lastProgress[i] = progress;
    el.style.backgroundPositionX = `${(1 - progress) * 100}%`;
  }
};

onMounted(() => {
  frames.add(renderFrame);
  if (!document.hidden) renderFrame(getNowPlayingCurrentMs());
});
onUpdated(() => {
  if (!document.hidden) renderFrame(getNowPlayingCurrentMs());
});
onBeforeUnmount(() => {
  frames.delete(renderFrame);
});
</script>

<template>
  <div class="dl-line" :style="lineStyle">
    <span class="dl-line-inner">
      <template v-if="wordByWord">
        <span
          v-for="(word, i) in line.words"
          :key="i"
          :ref="(el) => setWordRef(el, i)"
          class="dl-word"
        >
          {{ word.word }}
        </span>
      </template>
      <span v-else class="dl-static">{{ line.words.map((w) => w.word).join("") }}</span>
    </span>
  </div>
</template>

<style scoped>
.dl-line {
  display: flex;
  align-items: center;
  white-space: nowrap;
}
.dl-line-inner {
  display: inline-block;
  text-align: center;
}
.dl-word {
  display: inline;
  color: transparent;
  -webkit-text-fill-color: transparent;
  /* 背景宽度多出一个字宽和渐变带，位移两端恰好全暗与全亮 */
  background-image: linear-gradient(
    90deg,
    var(--di-played) calc(50% - 2px),
    var(--di-unplayed) calc(50% + 2px)
  );
  background-size: calc(200% + 4px) 100%;
  background-position-x: 100%;
  background-repeat: no-repeat;
  -webkit-background-clip: text;
  background-clip: text;
}
.dl-static {
  display: inline-block;
  color: var(--di-played);
}
</style>
