import { expect, it, vi } from "vitest";
import { registerStatsIpc } from "./stats";

const mocks = vi.hoisted(() => ({ handle: vi.fn(), sender: {}, report: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { handle: mocks.handle, on: vi.fn() } }));
vi.mock("@main/window", () => ({ getMainWindow: () => ({ webContents: mocks.sender }) }));
vi.mock("@main/database", () => ({}));
vi.mock("@main/database/playStats", () => ({}));
vi.mock("@main/database/annualReport", () => ({
  getReportYears: mocks.report,
  getAnnualReport: mocks.report,
  saveAnnualPlaylist: mocks.report,
}));

it("仅主窗口能查询年度历史和保存年度歌单", () => {
  registerStatsIpc();
  for (const channel of [
    "stats:getReportYears",
    "stats:getAnnualReport",
    "stats:saveAnnualPlaylist",
  ]) {
    const handler = mocks.handle.mock.calls.find(([name]) => name === channel)![1];
    expect(() => handler({ sender: {} }, 2025, 1, "歌单")).toThrow("窗口来源无效");
    expect(mocks.report).not.toHaveBeenCalled();
    handler({ sender: mocks.sender }, 2025, 1, "歌单");
    expect(mocks.report).toHaveBeenCalledOnce();
    mocks.report.mockClear();
  }
});
