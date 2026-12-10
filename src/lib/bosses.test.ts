import { describe, expect, it } from "vite-plus/test";
import {
  decodeRunHash,
  encodeRunHash,
  parseBosses,
  parseRun,
  parseSettings,
  pickRush,
  poolFor,
  rerollOne,
  sizedImage,
  DEFAULT_SETTINGS,
} from "./bosses";

const bosses = parseBosses({
  games: [
    { name: "One", bosses: [{ name: "Alpha" }, { name: "Beta" }, { name: "Alpha" }, { name: "" }] },
    {
      name: "Two",
      bosses: [{ name: "Gamma", image: "https://x/g.png", wiki: "https://x/wiki/Gamma" }],
    },
    { name: "Three", bosses: [{ name: "Delta" }, { image: "no-name.png" }] },
    { bosses: [{ name: "No game" }] },
  ],
});

function seeded(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

describe("parseBosses", () => {
  it("keeps valid entries once each", () => {
    expect(bosses.map((b) => b.id)).toEqual(["one-alpha", "one-beta", "two-gamma", "three-delta"]);
    expect(bosses[2]).toEqual({
      id: "two-gamma",
      name: "Gamma",
      game: "Two",
      image: "https://x/g.png",
      wiki: "https://x/wiki/Gamma",
    });
  });

  it("rejects a file without a games array", () => {
    expect(() => parseBosses([])).toThrow();
  });
});

describe("pickRush", () => {
  it("returns distinct bosses up to the requested count", () => {
    for (let s = 1; s < 50; s++) {
      const rush = pickRush(bosses, 3, false, seeded(s));
      expect(rush).toHaveLength(3);
      expect(new Set(rush.map((b) => b.id)).size).toBe(3);
    }
  });

  it("never repeats a game when onePerGame is on", () => {
    for (let s = 1; s < 50; s++) {
      const rush = pickRush(bosses, 4, true, seeded(s));
      expect(rush).toHaveLength(3);
      expect(new Set(rush.map((b) => b.game)).size).toBe(3);
    }
  });

  it("respects disabled games and excluded bosses", () => {
    const pool = poolFor(bosses, {
      ...DEFAULT_SETTINGS,
      disabledGames: ["Two"],
      excludedBosses: ["one-beta"],
    });
    expect(
      pickRush(pool, 10, false)
        .map((b) => b.id)
        .sort(),
    ).toEqual(["one-alpha", "three-delta"]);
  });
});

describe("rerollOne", () => {
  it("picks a boss not already in the rush", () => {
    const rush = [bosses[0], bosses[2]];
    for (let s = 1; s < 30; s++) {
      const next = rerollOne(bosses, rush, 0, false, seeded(s));
      expect(["one-beta", "three-delta"]).toContain(next?.id);
    }
  });

  it("frees only the rerolled slot's game when onePerGame is on", () => {
    expect(rerollOne(bosses, [bosses[0], bosses[2]], 1, true, () => 0)?.id).toBe("three-delta");
  });

  it("returns undefined when nothing else fits", () => {
    expect(rerollOne(bosses.slice(0, 2), bosses.slice(0, 2), 0, false)).toBeUndefined();
  });
});

describe("stored state", () => {
  it("drops unknown games and bosses from settings", () => {
    const s = parseSettings(
      { count: 99, disabledGames: ["Two", "Gone"], excludedBosses: ["x"], onePerGame: true },
      bosses,
    );
    expect(s).toEqual({ count: 12, disabledGames: ["Two"], excludedBosses: [], onePerGame: true });
  });

  it("round-trips a run through the share hash without progress", () => {
    const run = { bossIds: ["two-gamma", "one-alpha"], beaten: [true, false] };
    expect(decodeRunHash(encodeRunHash(run), bosses)).toEqual({ ...run, beaten: [false, false] });
  });

  it("rejects runs that name unknown bosses", () => {
    expect(parseRun({ bossIds: ["one-alpha", "ghost"] }, bosses)).toBeUndefined();
    expect(decodeRunHash("#rush=", bosses)).toBeUndefined();
  });
});

describe("sizedImage", () => {
  it("asks Fandom for a scaled copy and keeps the cache buster", () => {
    const url = "https://static.wikia.nocookie.net/hk/images/0/06/A.png/revision/latest?cb=2018";
    expect(sizedImage(url, 96)).toBe(
      "https://static.wikia.nocookie.net/hk/images/0/06/A.png/revision/latest/scale-to-width-down/96?cb=2018",
    );
    expect(sizedImage(url.replace("?cb=2018", ""), 96)).toMatch(/\/scale-to-width-down\/96$/);
  });

  it("leaves other hosts and already scaled Fandom images alone", () => {
    expect(sizedImage("https://terraria.wiki.gg/images/Betsy.png?f89f2c", 96)).toBe(
      "https://terraria.wiki.gg/images/Betsy.png?f89f2c",
    );
    const scaled =
      "https://static.wikia.nocookie.net/hk/images/0/06/A.png/revision/latest/scale-to-width-down/200";
    expect(sizedImage(scaled, 96)).toBe(scaled);
  });
});

describe("parseBosses wiki links", () => {
  it("keeps https wiki links and drops anything else", () => {
    const parsed = parseBosses({
      games: [
        {
          name: "G",
          bosses: [
            { name: "A", wiki: "https://g.wiki.gg/wiki/A" },
            { name: "B", wiki: "javascript:alert(1)" },
            { name: "C", wiki: "http://g.example/C" },
          ],
        },
      ],
    });
    expect(parsed.map((b) => b.wiki)).toEqual(["https://g.wiki.gg/wiki/A", undefined, undefined]);
  });
});
