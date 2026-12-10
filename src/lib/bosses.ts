export type Boss = {
  id: string;
  name: string;
  game: string;
  image?: string;
  /** The boss's page on the wiki its portrait comes from. */
  wiki?: string;
};

export type Settings = {
  count: number;
  disabledGames: string[];
  excludedBosses: string[];
  onePerGame: boolean;
};

export type Run = {
  bossIds: string[];
  beaten: boolean[];
};

export const MIN_COUNT = 1;
export const MAX_COUNT = 12;

export const DEFAULT_SETTINGS: Settings = {
  count: 5,
  disabledGames: [],
  excludedBosses: [],
  onePerGame: false,
};

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

type RawBoss = { name?: unknown; image?: unknown; wiki?: unknown };
type RawGame = { name?: unknown; bosses?: unknown };

/**
 * Parses `{ games: [{ name, bosses: [{ name, image }] }] }` into a flat list.
 * Drops entries without a name and keeps duplicate bosses once.
 */
export function parseBosses(raw: unknown): Boss[] {
  const games = (raw as { games?: unknown } | null)?.games;
  if (!Array.isArray(games)) throw new Error("bosses.json must have a games array");
  const seen = new Set<string>();
  const bosses: Boss[] = [];
  for (const g of games as RawGame[]) {
    if (typeof g?.name !== "string" || !Array.isArray(g.bosses)) continue;
    const game = g.name.trim();
    for (const entry of g.bosses as RawBoss[]) {
      if (typeof entry?.name !== "string") continue;
      const name = entry.name.trim();
      if (!name || !game) continue;
      const id = slugify(`${game}-${name}`);
      if (seen.has(id)) continue;
      seen.add(id);
      const image = typeof entry.image === "string" && entry.image ? entry.image : undefined;
      // Only https links reach an href, so the data can never inject a javascript: URL.
      const wiki =
        typeof entry.wiki === "string" && entry.wiki.startsWith("https://")
          ? entry.wiki
          : undefined;
      bosses.push({ id, name, game, image, wiki });
    }
  }
  return bosses;
}

export function gamesOf(bosses: Boss[]): string[] {
  return [...new Set(bosses.map((b) => b.game))].sort((a, b) => a.localeCompare(b));
}

export function poolFor(bosses: Boss[], settings: Settings): Boss[] {
  const disabled = new Set(settings.disabledGames);
  const excluded = new Set(settings.excludedBosses);
  return bosses.filter((b) => !disabled.has(b.game) && !excluded.has(b.id));
}

/** How many bosses a rush can hold with these settings. */
export function maxRushSize(pool: Boss[], onePerGame: boolean): number {
  return onePerGame ? new Set(pool.map((b) => b.game)).size : pool.length;
}

/** Picks up to `count` distinct bosses from the pool, at most one per game when asked. */
export function pickRush(
  pool: Boss[],
  count: number,
  onePerGame: boolean,
  random: () => number = Math.random,
): Boss[] {
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked: Boss[] = [];
  const usedGames = new Set<string>();
  for (const boss of shuffled) {
    if (picked.length >= count) break;
    if (onePerGame && usedGames.has(boss.game)) continue;
    usedGames.add(boss.game);
    picked.push(boss);
  }
  return picked;
}

/** Picks one replacement for `slot`, avoiding bosses already in the rush (and their games when onePerGame). */
export function rerollOne(
  pool: Boss[],
  rush: Boss[],
  slot: number,
  onePerGame: boolean,
  random: () => number = Math.random,
): Boss | undefined {
  const others = rush.filter((_, i) => i !== slot);
  const takenIds = new Set(rush.map((b) => b.id));
  const takenGames = new Set(others.map((b) => b.game));
  const candidates = pool.filter(
    (b) => !takenIds.has(b.id) && !(onePerGame && takenGames.has(b.game)),
  );
  if (candidates.length === 0) return undefined;
  return candidates[Math.floor(random() * candidates.length)];
}

export function clampCount(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.count;
  return Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.round(n)));
}

/** Validates settings read from storage against the current boss list. */
export function parseSettings(raw: unknown, bosses: Boss[]): Settings {
  const r = (raw ?? {}) as Partial<Record<keyof Settings, unknown>>;
  const games = new Set(bosses.map((b) => b.game));
  const ids = new Set(bosses.map((b) => b.id));
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    count: clampCount(typeof r.count === "number" ? r.count : DEFAULT_SETTINGS.count),
    disabledGames: strings(r.disabledGames).filter((g) => games.has(g)),
    excludedBosses: strings(r.excludedBosses).filter((id) => ids.has(id)),
    onePerGame: r.onePerGame === true,
  };
}

/** Validates a run from storage or a share link. Unknown ids drop the whole run. */
export function parseRun(raw: unknown, bosses: Boss[]): Run | undefined {
  const r = raw as Partial<Record<keyof Run, unknown>> | null;
  if (!r || !Array.isArray(r.bossIds) || r.bossIds.length === 0) return undefined;
  const ids = new Set(bosses.map((b) => b.id));
  if (!r.bossIds.every((id) => typeof id === "string" && ids.has(id))) return undefined;
  const bossIds = (r.bossIds as string[]).slice(0, MAX_COUNT);
  const beaten = bossIds.map((_, i) => Array.isArray(r.beaten) && r.beaten[i] === true);
  return { bossIds, beaten };
}

/** Share links carry the rush as `#rush=id,id,id`; progress stays local. */
export function encodeRunHash(run: Run): string {
  return `#rush=${run.bossIds.map(encodeURIComponent).join(",")}`;
}

export function decodeRunHash(hash: string, bosses: Boss[]): Run | undefined {
  const match = /^#rush=(.+)$/.exec(hash);
  if (!match) return undefined;
  return parseRun({ bossIds: match[1].split(",").map(decodeURIComponent) }, bosses);
}

const FANDOM_IMAGE = /^(https:\/\/static\.wikia\.nocookie\.net\/.+\/revision\/latest)(\?.*)?$/;

/**
 * Asks the image host for a copy about `width` pixels wide. Fandom otherwise
 * sends the full-size original, often 1–2 MB for a tile drawn at 44 px.
 * Fandom never scales up, so a width above the original's returns the original.
 */
export function sizedImage(url: string, width: number): string {
  const match = FANDOM_IMAGE.exec(url);
  if (!match) return url;
  return `${match[1]}/scale-to-width-down/${width}${match[2] ?? ""}`;
}
