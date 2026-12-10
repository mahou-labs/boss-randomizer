# Boss Rush Randomizer

Roll a random boss rush from bosses across many games. Pick which games are in the pool, how many bosses to fight, and mark each one beaten as you go.

The site is fully static. Settings and progress stay in the browser's local storage, and the current rush lives in the URL hash, so a copied link reproduces it.

## Boss data

Bosses come from `src/data/bosses.json`, an array of entries like this:

```json
{ "name": "Boss name", "game": "Game title", "image": "https://example.com/boss.png" }
```

`image` is optional. A boss without one, or whose image fails to load, shows a colored monogram. Entries missing a name or game are dropped, and duplicates are kept once.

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
