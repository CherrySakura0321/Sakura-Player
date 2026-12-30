import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnnualReport, getReportYears, saveAnnualPlaylist } from "./annualReport";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("./index", () => ({ getDb: () => state.db }));
vi.mock("@main/store", () => ({
  store: { get: () => ({ minDurationMs: 5000, hiddenFolders: ["hidden"] }) },
}));

let db: DatabaseSync;
const now = new Date(2032, 5, 20, 13, 30);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  db = new DatabaseSync(":memory:");
  db.function("folder_visible", (file) => Number(!String(file).startsWith("hidden/")));
  state.db = {
    prepare: db.prepare.bind(db),
    transaction: (run: () => unknown) => () => {
      db.exec("SAVEPOINT nested");
      try {
        const result = run();
        db.exec("RELEASE nested");
        return result;
      } catch (error) {
        db.exec("ROLLBACK TO nested; RELEASE nested");
        throw error;
      }
    },
  };
  db.exec(`
    CREATE TABLE play_history (id INTEGER PRIMARY KEY, track_id TEXT, source TEXT, started_at INTEGER, listened_ms INTEGER, track_json TEXT);
    CREATE INDEX idx_play_history_started ON play_history(started_at);
    CREATE TABLE tracks (id TEXT PRIMARY KEY, cover TEXT, path TEXT, duration INTEGER DEFAULT 60000, cue_audio_path TEXT);
    INSERT INTO tracks (id,cover,path) VALUES ('a','a.jpg','a.flac'),('b',NULL,'b.flac');
    CREATE TABLE playlists (id TEXT PRIMARY KEY, type TEXT, title TEXT, description TEXT, cover TEXT, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE playlist_tracks (playlist_id TEXT, track_id TEXT, position INTEGER, added_at INTEGER);
  `);
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

/**
 * 插入模拟的播放快照
 * @param id - 曲目编号
 * @param at - 开始时间
 * @param details - 额外的来源或元数据
 */
const record = (id: string, at: number, details: Record<string, unknown> = {}) => {
  const track = {
    id,
    source: "local",
    title: id,
    artists: [{ name: "乐团" }],
    album: { name: "合辑" },
    ...details,
  };
  db.prepare("INSERT INTO play_history VALUES (NULL,?,?,?,?,?)").run(
    id,
    track.source,
    at,
    42000,
    JSON.stringify(track),
  );
};

describe("年度听歌报告", () => {
  it("历史照常统计，保存时重新排除隐藏目录、短音频和已有分轨的整轨", () => {
    db.exec(`
      INSERT INTO tracks (id,path,duration) VALUES ('short','short.wav',1000),('disc','disc.flac',300000);
      INSERT INTO tracks (id,path,cue_audio_path) VALUES ('cue','cue:1','disc.flac');
      UPDATE tracks SET path='hidden/b.flac' WHERE id='b';
    `);
    for (const id of ["a", "b", "short", "disc", "cue"]) record(id, +now);
    const report = getAnnualReport(2032);
    expect(report).toMatchObject({ playCount: 5, localCount: 2 });
    db.exec("UPDATE tracks SET path='hidden/a.flac' WHERE id='a'");
    expect(saveAnnualPlaylist(2032, report.through, "歌单").trackCount).toBe(1);
    expect(db.prepare("SELECT track_id FROM playlist_tracks").all()).toEqual([{ track_id: "cue" }]);
  });

  it("可选年份与本地自然年使用同一最早日期", () => {
    const first = +new Date(1970, 0, 1);
    record("a", first - 1);
    expect(getReportYears()).toEqual([]);
    record("b", first);
    expect(getReportYears()).toEqual([1970]);
    expect(getAnnualReport(1970).playCount).toBe(1);
  });

  it("展示快照不向报告传递本地文件路径、原图或插件私有字段", () => {
    record("a", +now, { path: "private", coverOriginal: "original", plugin: { musicInfo: {} } });
    const report = getAnnualReport(2032);
    for (const track of [report.song?.track, report.first?.track, report.discoveries.song?.track]) {
      expect(track?.id).toBe("a");
      for (const key of ["path", "coverOriginal", "plugin"]) expect(track).not.toHaveProperty(key);
    }
  });

  it("历史快照结构损坏时仍统计播放，不让错误的艺人或专辑中断报告", () => {
    record("a", +now - 3, { artists: [null, { name: 3 }, { name: "乐团" }] });
    record("b", +now - 2, { artists: {}, album: { name: 4 } });
    record("c", +now - 1, { artists: null, title: {} });
    record("d", +now, { artists: [{ name: "乐团" }] });
    expect(getAnnualReport(2032)).toMatchObject({
      playCount: 4,
      first: { track: { artists: [{ name: "乐团" }] } },
      artist: { artist: { name: "乐团" }, playCount: 2 },
    });
  });

  it("同名但专辑歌手不同的本地专辑分别统计，同一合辑的不同演唱者合并", () => {
    const album = { name: "精选集", artist: "甲" };
    record("a", +now - 2, { album });
    record("b", +now - 1, { album, artists: [{ name: "乙" }] });
    record("c", +now, { album: { ...album, artist: "乙" } });
    expect(getAnnualReport(2032).rankings.album.map((item) => item.playCount)).toEqual([2, 1]);
  });

  it("自然年两端按本地午夜划分，包含闰日和年末最后一毫秒", () => {
    const start = +new Date(2024, 0, 1);
    const end = +new Date(2025, 0, 1);
    record("outside", start - 1);
    record("b", end - 1);
    record("a", start);
    record("a", +new Date(2024, 1, 29, 12));
    record("a", +new Date(2024, 1, 29, 22));
    record("outside", end);
    expect(getReportYears()).toEqual([2025, 2024, 2023]);
    expect(getAnnualReport(2024)).toMatchObject({
      through: end - 1,
      dayCount: 3,
      trackCount: 2,
      playCount: 4,
      listenedMs: 168000,
      first: { track: { id: "a" }, startedAt: start },
      song: { track: { id: "a" }, playCount: 3 },
      album: { playCount: 4 },
      artist: { playCount: 4 },
      monthly: [1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    });
  });
  it("无记录可回看空状态，当前年份忽略未来的记录，跨年后自动出现新年份", () => {
    expect(getReportYears()).toEqual([]);
    expect(getAnnualReport(2032)).toMatchObject({
      playCount: 0,
      first: null,
      song: null,
      monthly: Array(12).fill(0),
    });
    record("a", +now);
    record("b", +now + 1);
    record("a", +new Date(2034, 0, 1));
    expect(getReportYears()).toEqual([2032]);
    expect(getAnnualReport(2032)).toMatchObject({ through: +now, playCount: 1, dayCount: 1 });
    expect(() => getAnnualReport(2034)).toThrow();
    expect(() => getAnnualReport(2031.5)).toThrow();
    vi.setSystemTime(new Date(2034, 0, 1));
    expect(getReportYears()).toEqual([2034, 2032]);
    expect(getAnnualReport(2032).playCount).toBe(2);
  });
  it("区分同编号的不同来源、串流服务器和媒体版本，同一位合唱者只计一次", () => {
    const track = { source: "streaming", serverId: "s", serverRevision: 1 };
    record("a", +now - 5);
    record("a", +now - 4, { source: "netease" });
    record("a", +now - 3, track);
    record("a", +now - 2, { ...track, serverId: "x" });
    record("a", +now - 1, { ...track, serverRevision: 2 });
    record("a", +now, {
      ...track,
      artists: [{ name: "同伴" }, { name: "乐团" }, { name: "乐团" }],
    });
    expect(getAnnualReport(2032)).toMatchObject({
      trackCount: 5,
      localCount: 1,
      song: { track, playCount: 2 },
      artist: { artist: { name: "乐团" }, playCount: 2 },
      album: { playCount: 2 },
    });
  });
  it("曲目已移除仍展示历史，缺少歌手专辑时不虚构榜首，损坏的首曲不替换成下一首", () => {
    record("x", +now - 1);
    db.exec("UPDATE play_history SET track_json='invalid'");
    record("y", +now, { artists: [], album: null });
    expect(getAnnualReport(2032)).toMatchObject({
      playCount: 2,
      trackCount: 2,
      localCount: 0,
      first: { track: null, startedAt: +now - 1 },
      song: { track: { id: "y" } },
      artist: null,
      album: null,
    });
  });
  it("只保存本年度仍在曲库的歌曲，按次数去重排序并保留歌单封面", () => {
    record("b", +now - 30);
    record("a", +now - 29);
    record("a", +now - 28);
    record("x", +now - 27);
    record("b", +now - 3, { source: "netease" });
    record("b", +new Date(2031, 8, 1));
    const report = getAnnualReport(2032);
    record("b", +now + 1);
    vi.setSystemTime(+now + 2);
    const playlist = saveAnnualPlaylist(2032, report.through, "歌单");
    expect(playlist).toMatchObject({ trackCount: 2, cover: "a.jpg" });
    expect(db.prepare("SELECT track_id FROM playlist_tracks ORDER BY position").all()).toEqual([
      { track_id: "a" },
      { track_id: "b" },
    ]);
    db.exec("DELETE FROM tracks");
    expect(() => saveAnnualPlaylist(2032, report.through, "空歌单")).toThrow();
    expect(db.prepare("SELECT title FROM playlists").all()).toEqual([{ title: "歌单" }]);
  });
});

describe("年度篇章", () => {
  it("按本地小时、午夜和闰日计数，单曲多项合并，热力图不跨年", () => {
    record("a", +new Date(2023, 11, 31));
    record("a", +new Date(2024, 1, 28, 23));
    record("a", +new Date(2024, 1, 29, 0));
    record("a", +new Date(2024, 1, 29, 4, 59));
    record("b", +new Date(2024, 1, 29, 5));
    record("a", +new Date(2024, 2, 1, 4));
    record("a", +new Date(2025, 0, 1));
    const r = getAnnualReport(2024);
    expect(r.hourly).toHaveLength(24);
    expect(r.hourly[4]).toBe(2);
    expect(r.night).toMatchObject({ track: { id: "a" }, playCount: 3 });
    expect(r.streak).toBe(3);
    expect(r.daily[1]).toEqual({ day: "2024-02-29", playCount: 3 });
    expect(r.longest).toMatchObject({
      listenedMs: 126000,
      song: { track: { id: "a" }, playCount: 2 },
    });
    expect(r.favorites).toHaveLength(1);
    expect(r.favorites[0]).toMatchObject({
      months: 2,
      loop: { plays: 2 },
      reunion: { from: +new Date(2023, 11, 31), to: +new Date(2024, 1, 28, 23) },
    });
  });
  it("冬季只合并当年一二十二月，其他季节和空月互不影响", () => {
    for (const month of [0, 1, 11]) record("a", +new Date(2024, month, 1));
    for (const month of [2, 4, 5, 7, 8, 10]) record("b", +new Date(2024, month, 1));
    for (let i = 0; i < 6; i++) {
      record("x", +new Date(2023, 11, 1));
      record("y", +new Date(2025, 0, 1));
    }
    const r = getAnnualReport(2024);
    expect(r.seasons.map((v) => [v?.track.id, v?.playCount])).toEqual([
      ["b", 2],
      ["b", 2],
      ["b", 2],
      ["a", 3],
    ]);
    expect(r.monthlySongs[3]).toBeNull();
    expect(r.monthlySongs[10]?.track.id).toBe("b");
    expect(getAnnualReport(2025).seasons.slice(0, 3)).toEqual([null, null, null]);
  });
  it("新的相遇查全部旧记录，不用未来年份，重听取相邻播放最长间隔", () => {
    record("a", +new Date(2018, 0, 1));
    record("a", +new Date(2023, 11, 31));
    record("a", +new Date(2024, 0, 1));
    record("b", +new Date(2024, 0, 1), { artists: [{ name: "新人" }] });
    record("b", +new Date(2024, 3, 1), { artists: [{ name: "新人" }] });
    record("b", +new Date(2025, 0, 1), { artists: [{ name: "新人" }] });
    const r = getAnnualReport(2024);
    expect(r.discoveries).toMatchObject({
      songs: 1,
      artists: 1,
      song: { track: { id: "b" } },
      artist: { artist: { name: "新人" } },
    });
    expect(r.favorites[0].reunion).toEqual({
      from: +new Date(2024, 0, 1),
      to: +new Date(2024, 3, 1),
    });
    expect(getAnnualReport(2025).discoveries.songs).toBe(0);
    expect(getAnnualReport(2018).previous).toBeNull();
  });
  it("同期对比截至相同月日和时间，闰日回到二月末，缺同期则不显示", () => {
    vi.setSystemTime(new Date(2032, 1, 29, 10));
    record("a", +new Date(2032, 1, 29, 9));
    record("b", +new Date(2031, 2, 1));
    record("b", +new Date(2031, 1, 28, 10, 1));
    expect(getAnnualReport(2032).previous).toBeNull();
    record("c", +new Date(2031, 1, 28, 10), { artists: [{ name: "旧友" }] });
    expect(getAnnualReport(2032).previous).toEqual({
      through: +new Date(2031, 1, 28, 10),
      listenedMs: 42000,
      trackCount: 1,
      artist: "旧友",
    });
  });
  it("三榜截取前十，单条历史不补位、不推断重听或跨月", () => {
    for (let i = 0; i < 13; i++)
      record(String(i), +now - 13 + i, {
        artists: [{ name: String(i) }],
        album: { name: String(i) },
      });
    record("0", +now);
    const r = getAnnualReport(2032);
    for (const list of Object.values(r.rankings)) {
      expect(list).toHaveLength(10);
      expect(list.slice(0, 2).map((v) => v.track.id)).toEqual(["0", "12"]);
    }
    record("a", +new Date(2022, 10, 1));
    const sparse = getAnnualReport(2022);
    expect(sparse.rankings.artist).toHaveLength(1);
    expect(sparse.favorites).toEqual([]);
  });
});
