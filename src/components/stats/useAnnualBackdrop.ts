import type { Ref } from "vue";
import type { AnnualReport } from "@shared/types/stats";
import { extractColorFromImageUrl } from "@/utils/color";

/**
 * 只采样本次报告的曲目缩略图，换年份或关闭时释放其颜色缓存
 * @param report - 当前打开的年度报告
 * @param chapter - 报告章节
 * @param season - 当前季节，按春夏秋冬排列
 * @param month - 当前月份，从零开始
 * @returns 当前封面代表色，空值使用固定中性色
 */
export const useAnnualBackdrop = (
  report: Ref<AnnualReport | undefined>,
  chapter: Ref<string>,
  season?: Ref<number>,
  month?: Ref<number>,
) => {
  const color = ref<string | null>(null);
  const samples = new Map<string, string | null>();
  const cover = computed(() => {
    const data = report.value;
    if (!data) return;
    if (chapter.value === "seasons" && season) return data.seasons[season.value]?.track.cover;
    if (chapter.value === "monthly" && month) return data.monthlySongs[month.value]?.track.cover;
    if (chapter.value === "habits") return data.night?.track.cover;
    if (chapter.value === "calendar") return data.longest?.song?.track.cover;
    if (chapter.value === "favorites") return data.favorites[0]?.track.cover;
    if (chapter.value === "discoveries") return data.discoveries.song?.track.cover;
    if (chapter.value === "artist") return data.artist?.track.cover;
    if (chapter.value === "album") return data.album?.track.album?.cover || data.album?.track.cover;
    if (chapter.value === "first") return data.first?.track?.cover;
    return data.song?.track.cover;
  });

  watch(
    [report, cover],
    async ([data, image], [previous], onCleanup) => {
      if (previous !== data) {
        samples.clear();
        color.value = null;
      }
      if (!data) return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      const song = data.song?.track.cover;
      for (const url of new Set([image, song])) {
        if (!url) continue;
        let result = samples.get(url);
        if (result === undefined) {
          color.value = song ? (samples.get(song) ?? null) : null;
          result = await extractColorFromImageUrl(url, controller.signal);
          if (controller.signal.aborted) return;
          samples.set(url, result);
        }
        if (result) {
          color.value = result;
          return;
        }
      }
      color.value = null;
    },
    { immediate: true },
  );
  return color;
};
