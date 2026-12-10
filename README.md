# Boss Rush Randomizer

Roll a random boss rush from bosses across many games. Pick which games are in the pool, how many bosses to fight, and mark each one beaten as you go.

The site is fully static, with three pages: `/` rolls and tracks the rush, `/games/` turns games on and off, and `/bosses/` browses the pool and excludes single bosses. Tabs switch with native cross-document view transitions, so there is no client router.

Settings and progress stay in the browser's local storage, and the current rush lives in the URL hash, so a copied link reproduces it.

## Boss data

Bosses come from `src/data/bosses.json`, grouped by game:

```json
{
  "games": [
    {
      "name": "Game title",
      "bosses": [{ "name": "Boss name", "image": "https://example.com/boss.png" }]
    }
  ]
}
```

`wiki` links each boss to its wiki page, from the Rush cards and the Bosses grid; only `https` links are kept. Other fields (`slug`, `image_type`, `generated`) are ignored. `image` and `wiki` are optional. A boss without an image, or whose image fails to load, shows a colored monogram. Entries missing a name are dropped, and duplicates are kept once.

Images are hotlinked from the games' wikis. Fandom (`static.wikia.nocookie.net`) refuses requests without a `Referer` header, so the page must keep sending one; don't set `referrerpolicy="no-referrer"` on boss images.

## Commands

| Command        | Action                                   |
| :------------- | :--------------------------------------- |
| `vp install`   | Install dependencies                     |
| `vp run dev`   | Start the dev server at `localhost:4321` |
| `vp run build` | Build the static site to `./dist/`       |
| `vp check`     | Format, lint and type check              |
| `vp test`      | Run unit tests                           |

## Deploying to Cloudflare Pages

Connect the repository in Cloudflare Pages with build command `pnpm build` and output directory `dist`. No server functions are needed.
