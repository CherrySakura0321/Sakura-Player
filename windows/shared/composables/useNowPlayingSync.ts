import type { InjectionKey, Ref, ShallowRef } from "vue";
import type { LyricLine } from "@shared/types/lyrics";
import type { NowPlayingPositionSync, NowPlayingSnapshot } from "@shared/types/nowPlaying";
import type { Track } from "@shared/types/player";
import { clampLastLineEnd } from "lyric-kit";

/** 同步偏差阈值 */
const SYNC_DRIFT_THRESHOLD = 300;

/** 提供给逐字高亮的非响应式当前播放时间 */
let currentNowPlayingMs = 0;

export const getNowPlayingCurrentMs = (): number => currentNowPlayingMs;

/** 当前窗口的逐字绘制回调，与行索引共用同一帧时间 */
export const nowPlayingFrameKey: InjectionKey<Set<(timeMs: number) => void>> =
  Symbol("nowPlayingFrame");

export interface NowPlayingSyncOptions {
  /** 选择当前主行索引的算法 */
  pickIndex: (lyric: LyricLine[], time: number) => number;
  /** 日志 / 错误前缀 */
  logTag: string;
}

export interface NowPlayingSync {
  track: ShallowRef<Track | null>;
  lyric: ShallowRef<LyricLine[]>;
  wordTimed: Ref<boolean>;
  playing: Ref<boolean>;
  primaryIndex: Ref<number>;
}

/**
 * 同步播放快照、时间锚点和逐帧歌词进度
 * @param options - 窗口的选行算法与日志标识
 * @returns 当前曲目、歌词、播放状态和主行索引
 */
export const useNowPlayingSync = (options: NowPlayingSyncOptions): NowPlayingSync => {
  const { pickIndex, logTag } = options;
  const frameListeners = new Set<(timeMs: number) => void>();
  provide(nowPlayingFrameKey, frameListeners);

  const track = shallowRef<Track | null>(null);
  const lyric = shallowRef<LyricLine[]>([]);
  const wordTimed = ref(false);
  const playing = ref(false);
  const primaryIndex = ref(-1);

  let anchorPos = 0;
  let anchorPerf = 0;
  let anchorInitialized = false;
  let rafId: number | null = null;
  /** 当前曲目歌词偏移（ms，正值为歌词提前） */
  let lyricOffsetMs = 0;
  /** 当前播放速度倍率，插值时把墙钟时长换算到源时间 */
  let speed = 1.0;

  const resetAnchor = (positionMs: number, sendTimestamp: number): void => {
    const ipcDelay = Math.max(0, Date.now() - sendTimestamp);
    anchorPos = positionMs + (playing.value ? ipcDelay * speed : 0);
    anchorPerf = performance.now();
    // currentNowPlayingMs 始终是「叠加 offset 后的歌词时间」，与 syncOnce 保持一致
    currentNowPlayingMs = anchorPos + lyricOffsetMs;
    anchorInitialized = true;
  };

  // 倍速变化：先按旧 speed 把锚点推到当前再换挡，避免视觉跳变
  const applySpeed = (nextSpeed: number): void => {
    if (nextSpeed === speed) return;
    if (anchorInitialized && playing.value) {
      anchorPos += (performance.now() - anchorPerf) * speed;
      anchorPerf = performance.now();
    }
    speed = nextSpeed;
  };

  // 仅当与 RAF 插值的偏差超过阈值时才重置锚点，避免每次 5Hz 同步都打断动画
  const applyAnchor = (positionMs: number, sendTimestamp: number, nextSpeed: number): void => {
    applySpeed(nextSpeed);
    if (!anchorInitialized || !playing.value) {
      resetAnchor(positionMs, sendTimestamp);
      return;
    }
    const ipcDelay = Math.max(0, Date.now() - sendTimestamp);
    const candidate = positionMs + ipcDelay * speed;
    const projected = anchorPos + (performance.now() - anchorPerf) * speed;
    if (Math.abs(candidate - projected) > SYNC_DRIFT_THRESHOLD) {
      resetAnchor(positionMs, sendTimestamp);
    }
  };

  /**
   * 应用歌词和播放快照，保留统一解析得到的逐字标记
   * @param snap - 主进程同步的当前播放快照
   */
  const applySnapshot = (snap: NowPlayingSnapshot): void => {
    track.value = snap.track;
    wordTimed.value = snap.source?.wordTimed ?? false;
    const mainLines = snap.lyric.filter((line) => !line.isBG);
    lyric.value = clampLastLineEnd(mainLines, snap.track?.duration);
    playing.value = snap.playing;
    speed = snap.speed;
    lyricOffsetMs = snap.lyricOffsetMs;
    primaryIndex.value = -1;
    resetAnchor(snap.position, snap.sendTimestamp);
  };

  /** 同步歌词行与逐字进度，暂停时也处理跳转和偏移变化 */
  const syncOnce = (): void => {
    const next = playing.value ? anchorPos + (performance.now() - anchorPerf) * speed : anchorPos;
    currentNowPlayingMs = next + lyricOffsetMs;
    const idx = pickIndex(lyric.value, currentNowPlayingMs);
    if (idx !== primaryIndex.value) primaryIndex.value = idx;
    if (!document.hidden) {
      for (const render of frameListeners) render(currentNowPlayingMs);
    }
  };

  const tick = (): void => {
    if (document.hidden) {
      rafId = null;
      return;
    }
    syncOnce();
    rafId = playing.value ? requestAnimationFrame(tick) : null;
  };

  const kickTick = (): void => {
    if (document.hidden || rafId !== null) return;
    rafId = requestAnimationFrame(tick);
  };

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    } else {
      kickTick();
    }
  };

  const unsubscribers: Array<() => void> = [];
  let awaitingSnapshot = true;

  onMounted(async () => {
    document.addEventListener("visibilitychange", onVisibilityChange);
    // 先订阅再请求，避免初始快照往返时漏掉切歌、跳转或偏移调整
    let position: NowPlayingPositionSync | undefined;
    let offset: number | undefined;
    unsubscribers.push(
      window.api.nowPlaying.onLyricChange((snap) => {
        awaitingSnapshot = false;
        applySnapshot(snap);
        kickTick();
      }),
      window.api.nowPlaying.onPositionSync((data) => {
        if (awaitingSnapshot) position = data;
        playing.value = data.playing;
        applyAnchor(data.position, data.sendTimestamp, data.speed);
        kickTick();
      }),
      window.api.nowPlaying.onLyricOffsetChange(({ offsetMs }) => {
        if (awaitingSnapshot) offset = offsetMs;
        lyricOffsetMs = offsetMs;
        // 暂停时主动重算一次
        syncOnce();
      }),
    );

    try {
      const snap = await window.api.nowPlaying.requestSnapshot();
      if (!awaitingSnapshot) return;
      applySnapshot({
        ...snap,
        ...(position && position.sendTimestamp >= snap.sendTimestamp ? position : {}),
        lyricOffsetMs: offset ?? snap.lyricOffsetMs,
      });
      kickTick();
    } catch (error) {
      if (awaitingSnapshot) console.error(`[${logTag}] requestSnapshot failed`, error);
    } finally {
      awaitingSnapshot = false;
    }
  });

  onBeforeUnmount(() => {
    awaitingSnapshot = false;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    for (const off of unsubscribers) off();
  });

  return { track, lyric, wordTimed, playing, primaryIndex };
};
