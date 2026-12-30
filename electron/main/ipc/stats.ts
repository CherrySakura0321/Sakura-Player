import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { getMainWindow } from "@main/window";
import { getAnnualReport, getReportYears, saveAnnualPlaylist } from "@main/database/annualReport";
import {
  insertPlayEvent,
  insertFavoriteEvent,
  getStatsSummary,
  getTopTracks,
  getRecentTracks,
  getPlayHistoryDaily,
  getPlayHistoryHourly,
  getTopAlbums,
  getTopArtists,
  getAlbumListeningStats,
} from "@main/database/playStats";
import { getLibraryStats } from "@main/database";
import type { PlayEventInput, FavoriteEventInput, AlbumListeningTrack } from "@shared/types/stats";

/**
 * 限制年度历史查询和歌单写入的来源
 * @param event - 发起报告操作的窗口事件
 */
const requireReportWindow = (event: IpcMainInvokeEvent): void => {
  if (event.sender !== getMainWindow()?.webContents) throw new Error("窗口来源无效");
};

/** 注册播放统计和年度报告处理器 */
export const registerStatsIpc = (): void => {
  ipcMain.handle("stats:getReportYears", (event) => {
    requireReportWindow(event);
    return getReportYears();
  });
  ipcMain.handle("stats:getAnnualReport", (event, year: number) => {
    requireReportWindow(event);
    return getAnnualReport(year);
  });
  ipcMain.handle(
    "stats:saveAnnualPlaylist",
    (event, year: number, through: number, title: string) => {
      requireReportWindow(event);
      return saveAnnualPlaylist(year, through, title);
    },
  );
  ipcMain.handle("stats:getAlbumListeningStats", (_event, tracks: AlbumListeningTrack[]) =>
    getAlbumListeningStats(tracks),
  );
  ipcMain.on("stats:recordPlay", (_event, payload: PlayEventInput) => {
    insertPlayEvent(payload);
  });
  ipcMain.on("stats:recordFavorite", (_event, payload: FavoriteEventInput) => {
    insertFavoriteEvent(payload);
  });
  ipcMain.handle("stats:getStatsSummary", () => getStatsSummary());
  ipcMain.handle("stats:getTopTracks", (_event, limit: number) => getTopTracks(limit));
  ipcMain.handle("stats:getRecentTracks", (_event, limit: number) => getRecentTracks(limit));
  ipcMain.handle("stats:getLibraryStats", () => getLibraryStats());
  ipcMain.handle("stats:getPlayHistoryDaily", (_event, days: number) => getPlayHistoryDaily(days));
  ipcMain.handle("stats:getPlayHistoryHourly", () => getPlayHistoryHourly());
  ipcMain.handle("stats:getTopAlbums", (_event, limit: number) => getTopAlbums(limit));
  ipcMain.handle("stats:getTopArtists", (_event, limit: number) => getTopArtists(limit));
};
