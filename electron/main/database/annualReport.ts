import type { Artist, Track } from "@shared/types/player";
import type { PlaylistSummary } from "@shared/types/playlist";
import type { AnnualFavorite, AnnualReport, TopArtist, TopTrack } from "@shared/types/stats";
import { getDb } from "./index";
import { addPlaylistTracks, createPlaylist, getPlaylists } from "./playlists";
import { libraryTrackFilter } from "./queries";

/**
 * 从时间索引向前跳到上一个有播放记录的年份
 * @returns 有记录的年份，最近的在前
 */
export const getReportYears = (): number[] => {
  const latest = getDb().prepare(
    "SELECT started_at FROM play_history WHERE started_at >= ? AND started_at < ? ORDER BY started_at DESC LIMIT 1",
  );
  const years: number[] = [];
  const earliest = +new Date(1970, 0, 1);
  let before = Date.now() + 1;
  while (true) {
    const row = latest.get(earliest, before) as { started_at: number } | undefined;
    if (!row) return years;
    const year = new Date(row.started_at).getFullYear();
    years.push(year);
    before = new Date(year, 0, 1).getTime();
  }
};

/**
 * 限定本地年度范围，当前年份只统计已发生的播放
 * @param year - 报告年份
 * @param through - 报告截止时刻，含该毫秒
 * @returns 起止时间，均包含在内
 */
const yearRange = (year: number, through = Date.now()): [number, number] => {
  if (
    !Number.isInteger(year) ||
    year < 1970 ||
    year > new Date().getFullYear() ||
    !Number.isSafeInteger(through)
  )
    throw new Error("无效的听歌报告日期");
  return [
    new Date(year, 0, 1).getTime(),
    Math.min(through, Date.now(), new Date(year + 1, 0, 1).getTime() - 1),
  ];
};

interface HistoryRow {
  id: number;
  track_id: string;
  source: string;
  started_at: number;
  listened_ms: number;
  track_json: string;
  local_id: string | null;
}

/** 计数只记快照行号，避免为整年曲库保留完整曲目 */
interface Rank {
  key: string;
  id: number;
  at: number;
  count: number;
  artist?: Artist;
}
type Counts = Map<string, Rank>;

/**
 * 统计播放并记录最近一次出现的位置
 * @param counts - 当前时间段的计数
 * @param key - 媒体身份
 * @param row - 当前播放
 * @param artist - 合唱中对应的艺术家
 * @returns 更新后的计数
 */
const tally = (counts: Counts, key: string, row: HistoryRow, artist?: Artist): Rank => {
  const rank = {
    key,
    id: row.id,
    at: row.started_at,
    count: (counts.get(key)?.count ?? 0) + 1,
    artist,
  };
  counts.set(key, rank);
  return rank;
};

/**
 * 按次数、最后播放时间及行号依次排序
 * @param left - 左侧候选
 * @param right - 右侧候选
 * @returns 排序差值
 */
const compare = (left: Rank, right: Rank) =>
  right.count - left.count || right.at - left.at || right.id - left.id;

/**
 * 提取少量榜首，避免对全部歌曲排序
 * @param counts - 当前榜单
 * @param limit - 返回数量
 * @returns 次数降序的入选记录
 */
const leaders = (counts: Counts, limit = 1): Rank[] => {
  const result: Rank[] = [];
  for (const item of counts.values()) {
    if (result.length === limit && compare(item, result[limit - 1]) >= 0) continue;
    result.push(item);
    result.sort(compare);
    if (result.length > limit) result.pop();
  }
  return result;
};

/**
 * 仅读取报告展示和统计所需字段，不传递本地路径和插件原始数据
 * @param json - 曲目快照
 * @returns 可用的曲目
 */
const readTrack = (json: string): Track | null => {
  try {
    const raw: Track = JSON.parse(json);
    if (!raw || typeof raw !== "object") return null;
    const artists: Artist[] = [];
    if (Array.isArray(raw.artists)) {
      for (const artist of raw.artists) {
        if (typeof artist?.name !== "string" || !artist.name.trim()) continue;
        artists.push({ id: artist.id, name: artist.name, avatar: artist.avatar });
      }
    }
    const album = raw.album;
    return {
      id: raw.id,
      source: raw.source,
      serverId: raw.serverId,
      serverRevision: raw.serverRevision,
      title: typeof raw.title === "string" ? raw.title : "",
      duration: raw.duration,
      cover: raw.cover,
      artists,
      album:
        typeof album?.name === "string" && album.name.trim()
          ? { id: album.id, name: album.name, artist: album.artist, cover: album.cover }
          : undefined,
    };
  } catch {
    return null;
  }
};

/**
 * 统一跨年比较的来源、服务器版本和合唱去重规则
 * @param row - 播放记录
 * @returns 曲目及关联的统计身份
 */
const identity = (row: HistoryRow) => {
  const track = readTrack(row.track_json);
  const source =
    row.source === "streaming"
      ? JSON.stringify([row.source, track?.serverId, track?.serverRevision ?? 0])
      : row.source;
  const artists = new Map<string, Artist>();
  for (const artist of track?.artists ?? []) {
    const key = artist.id ? "id:" + artist.id : "name:" + artist.name.trim().toLowerCase();
    artists.set(source + ":" + key, artist);
  }
  return { track, source, key: source + ":" + row.track_id, artists };
};

/**
 * 按当地日期生成日历键
 * @param date - 播放开始日期
 * @returns 年月日
 */
const dayKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");

/**
 * 汇总选中年的记录，向前核对首次出现、重听间隔和去年同期
 * @param year - 本地自然年
 * @returns 年度汇总、分时统计和各章节代表曲目
 */
export const getAnnualReport = (year: number): AnnualReport => {
  const [start, through] = yearRange(year);
  const db = getDb();
  const report: AnnualReport = {
    year,
    through,
    listenedMs: 0,
    playCount: 0,
    trackCount: 0,
    dayCount: 0,
    monthly: Array(12).fill(0),
    monthlySongs: Array(12).fill(null),
    seasons: Array(4).fill(null),
    hourly: Array(24).fill(0),
    night: null,
    daily: [],
    streak: 0,
    longest: null,
    favorites: [],
    discoveries: { songs: 0, artists: 0, song: null, artist: null },
    previous: null,
    rankings: { song: [], artist: [], album: [] },
    song: null,
    artist: null,
    album: null,
    first: null,
    localCount: 0,
  };
  const songs: Counts = new Map(),
    artists: Counts = new Map(),
    albums: Counts = new Map();
  const night: Counts = new Map(),
    daySongs: Counts = new Map(),
    monthSongs: Counts = new Map();
  const seasons: Counts[] = Array.from({ length: 4 }, () => new Map());
  const months: Counts = new Map(),
    first = new Map<string, Rank>();
  let streak = 0,
    lastDay = -1,
    lastMonth = -1,
    dayMs = 0;
  let longestSong: Rank | undefined, loop: Rank | undefined;
  let reunion: { rank: Rank; from: number; gap: number } | undefined;
  /**
   * 比较相邻两次播放的实际间隔，至少相隔三十整天
   * @param rank - 后一次播放
   * @param from - 上次播放时间
   */
  const compareGap = (rank: Rank, from: number) => {
    const gap = rank.at - from;
    if (gap >= 30 * 86400000 && gap > (reunion?.gap ?? 0)) reunion = { rank, from, gap };
  };
  const rows = db
    .prepare(
      `
    SELECT h.id, h.track_id, h.source, h.started_at, h.listened_ms, h.track_json, t.id AS local_id
    FROM play_history h LEFT JOIN tracks t ON h.source = 'local' AND t.id = h.track_id
      AND ${libraryTrackFilter("t.path")}
    WHERE h.started_at BETWEEN ? AND ? ORDER BY h.started_at, h.id
  `,
    )
    .iterate(start, through) as Iterable<HistoryRow>;
  const monthly: (Rank | undefined)[] = [];
  for (const row of rows) {
    const { track, source, key, artists: credits } = identity(row);
    const at = new Date(row.started_at);
    const month = at.getMonth(),
      hour = at.getHours();
    const day = Date.UTC(year, month, at.getDate()) / 86400000;
    if (day !== lastDay) {
      streak = day === lastDay + 1 ? streak + 1 : 1;
      report.streak = Math.max(report.streak, streak);
      report.daily.push({ day: dayKey(at), playCount: 0 });
      daySongs.clear();
      lastDay = day;
      dayMs = 0;
    }
    if (month !== lastMonth) {
      monthSongs.clear();
      lastMonth = month;
    }
    report.daily[report.daily.length - 1].playCount++;
    report.monthly[month]++;
    report.hourly[hour]++;
    report.playCount++;
    report.listenedMs += row.listened_ms;
    report.first ??= { startedAt: row.started_at, track: track?.title ? track : null };
    const prior = songs.get(key);
    const rank = tally(songs, key, row);
    if (!prior) {
      first.set(key, rank);
      if (row.local_id) report.localCount++;
    } else compareGap(rank, prior.at);
    const daily = tally(daySongs, key, row);
    if (!loop || daily.count >= loop.count) loop = daily;
    dayMs += row.listened_ms;
    if (dayMs >= (report.longest?.listenedMs ?? 0)) {
      if (report.longest?.day !== day) longestSong = leaders(daySongs)[0];
      else if (daily.count >= (longestSong?.count ?? 0)) longestSong = daily;
      report.longest = { day, listenedMs: dayMs, song: null };
    }
    const currentMonth = tally(monthSongs, key, row);
    if (currentMonth.count === 1) tally(months, key, row);
    if (currentMonth.count >= (monthly[month]?.count ?? 0)) monthly[month] = currentMonth;
    tally(seasons[Math.floor(((month + 10) % 12) / 3)], key, row);
    if (hour < 5) tally(night, key, row);
    const album = track?.album;
    if (album) {
      const key = album.id
        ? "id:" + album.id
        : JSON.stringify([album.name.trim(), album.artist || ""]);
      tally(albums, source + ":" + key, row);
    }
    for (const [artistKey, artist] of credits) tally(artists, artistKey, row, artist);
  }
  if (!report.playCount) return report;
  report.trackCount = songs.size;
  report.dayCount = report.daily.length;

  // 只持有选中年的候选，倒序找到上一条同曲播放后就不再计算更早的间隔
  const newSongs = new Map(songs),
    newArtists = new Map(artists);
  const end = new Date(through);
  const previousStart = +new Date(year - 1, 0, 1);
  const lastDate = new Date(year - 1, end.getMonth() + 1, 0).getDate();
  const previousEnd = +new Date(
    year - 1,
    end.getMonth(),
    Math.min(end.getDate(), lastDate),
    end.getHours(),
    end.getMinutes(),
    end.getSeconds(),
    end.getMilliseconds(),
  );
  const previousTracks = new Set<string>();
  const previousArtists: Counts = new Map();
  let previousMs = 0;
  const history = db
    .prepare(
      `
    SELECT id, track_id, source, started_at, listened_ms, track_json
    FROM play_history WHERE started_at < ? ORDER BY started_at DESC, id DESC
  `,
    )
    .iterate(start) as Iterable<HistoryRow>;
  for (const row of history) {
    if (row.started_at < previousStart && !newSongs.size && !newArtists.size) break;
    const { key, artists: credits } = identity(row);
    if (newSongs.delete(key)) compareGap(first.get(key)!, row.started_at);
    for (const artistKey of credits.keys()) newArtists.delete(artistKey);
    if (row.started_at < previousStart || row.started_at > previousEnd) continue;
    previousMs += row.listened_ms;
    previousTracks.add(key);
    for (const [artistKey, artist] of credits) {
      const previous = previousArtists.get(artistKey);
      if (previous) previous.count++;
      else tally(previousArtists, artistKey, row, artist);
    }
  }
  if (previousTracks.size)
    report.previous = {
      through: previousEnd,
      listenedMs: previousMs,
      trackCount: previousTracks.size,
      artist: leaders(previousArtists)[0]?.artist?.name ?? null,
    };

  const lookup = db.prepare("SELECT track_json FROM play_history WHERE id = ?");
  const snapshots = new Map<number, Track | null>();
  /**
   * 只读取最终入选的快照，同一条记录各个篇章共用
   * @param rank - 入选的计数
   * @returns 代表曲和次数
   */
  const example = (rank?: Rank): TopTrack | null => {
    if (!rank) return null;
    if (!snapshots.has(rank.id))
      snapshots.set(rank.id, readTrack((lookup.get(rank.id) as HistoryRow).track_json));
    const track = snapshots.get(rank.id);
    return track?.title ? { track, playCount: rank.count } : null;
  };
  /**
   * 为艺术家附上当年关联曲目
   * @param rank - 艺术家记录
   * @returns 艺术家及其代表曲目
   */
  const artistExample = (rank?: Rank): TopArtist | null => {
    const item = example(rank);
    return item && rank?.artist ? { ...item, artist: rank.artist } : null;
  };
  const topSongs = leaders(songs, 10);
  report.rankings.song = topSongs.map(example).filter((item) => item !== null);
  report.rankings.album = leaders(albums, 10)
    .map(example)
    .filter((item) => item !== null);
  report.rankings.artist = leaders(artists, 10)
    .map(artistExample)
    .filter((item) => item !== null);
  report.song = example(topSongs[0]);
  report.artist = report.rankings.artist[0] ?? null;
  report.album = report.rankings.album[0] ?? null;
  report.discoveries = {
    songs: newSongs.size,
    artists: newArtists.size,
    song: example(leaders(newSongs)[0]),
    artist: artistExample(leaders(newArtists)[0]),
  };
  report.monthlySongs = report.monthlySongs.map((_, i) => example(monthly[i]));
  report.seasons = seasons.map((season) => example(leaders(season)[0]));
  report.night = example(leaders(night)[0]);
  if (report.longest) {
    report.longest.song = example(longestSong);
    report.longest.day = longestSong!.at;
  }
  const favorites = new Map<string, AnnualFavorite>();
  /**
   * 合并同曲的单日、跨月和重听记录
   * @param rank - 入选曲目
   * @param detail - 对应纪录
   */
  const add = (rank: Rank, detail: Partial<AnnualFavorite>) => {
    const item = example(rank);
    if (item) favorites.set(rank.key, { track: item.track, ...favorites.get(rank.key), ...detail });
  };
  if (loop && loop.count > 1) add(loop, { loop: { day: loop.at, plays: loop.count } });
  const companion = leaders(months)[0];
  if (companion.count > 1) add(companion, { months: companion.count });
  if (reunion) add(reunion.rank, { reunion: { from: reunion.from, to: reunion.rank.at } });
  report.favorites = [...favorites.values()];
  return report;
};

/**
 * 按播放次数生成本地歌单，保存前再次检查曲目是否仍在曲库
 * @param year - 报告年份
 * @param through - 报告截止时刻
 * @param title - 歌单名称
 * @returns 包含实际曲目数的新歌单
 */
export const saveAnnualPlaylist = (
  year: number,
  through: number,
  title: string,
): PlaylistSummary => {
  const db = getDb();
  const range = yearRange(year, through);
  return db.transaction(() => {
    const rows = db
      .prepare(
        `
      SELECT h.track_id FROM play_history h JOIN tracks t ON t.id = h.track_id
      WHERE h.source = 'local' AND h.started_at BETWEEN ? AND ?
        AND ${libraryTrackFilter("t.path")}
      GROUP BY h.track_id ORDER BY COUNT(*) DESC, MAX(h.started_at) DESC, h.track_id
    `,
      )
      .all(...range) as { track_id: string }[];
    if (!rows.length) throw new Error("曲库中没有可保存的歌曲");
    const playlist = createPlaylist({ type: "local", title });
    addPlaylistTracks(
      playlist.id,
      rows.map((row) => row.track_id),
    );
    return getPlaylists().find((item) => item.id === playlist.id)!;
  })();
};
