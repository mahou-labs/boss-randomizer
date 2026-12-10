import { BOSSES, GAMES, hueOf, onSettings, paintArt, settings, updateSettings } from "./store";

const list = document.getElementById("games") as HTMLUListElement;
const summary = document.getElementById("games-summary")!;

const byGame = new Map<string, typeof BOSSES>();
for (const b of BOSSES) byGame.set(b.game, [...(byGame.get(b.game) ?? []), b]);

list.replaceChildren(
  ...GAMES.map((game, i) => {
    const bosses = byGame.get(game)!;
    const li = document.createElement("li");
    li.style.setProperty("--i", String(i));
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "game-card";
    btn.dataset.game = game;
    btn.style.setProperty("--hue", String(hueOf(game)));

    const faces = document.createElement("div");
    faces.className = "game-faces";
    for (const boss of bosses.filter((b) => b.image).slice(0, 3)) {
      const face = document.createElement("div");
      face.className = "game-face";
      paintArt(face, boss, "face", true);
      faces.append(face);
    }

    const text = document.createElement("div");
    text.className = "game-text";
    const name = document.createElement("strong");
    name.textContent = game;
    const count = document.createElement("span");
    count.textContent = `${bosses.length} bosses`;
    text.append(name, count);

    const toggle = document.createElement("span");
    toggle.className = "switch-track";
    toggle.setAttribute("aria-hidden", "true");

    btn.append(faces, text, toggle);
    li.append(btn);
    return li;
  }),
);

list.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".game-card");
  if (!btn) return;
  const game = btn.dataset.game!;
  const off = new Set(settings.disabledGames);
  if (off.has(game)) off.delete(game);
  else off.add(game);
  updateSettings({ disabledGames: [...off] });
});

document
  .getElementById("games-all")!
  .addEventListener("click", () => updateSettings({ disabledGames: [] }));
document
  .getElementById("games-none")!
  .addEventListener("click", () => updateSettings({ disabledGames: [...GAMES] }));

onSettings(() => {
  const off = new Set(settings.disabledGames);
  for (const btn of list.querySelectorAll<HTMLButtonElement>(".game-card")) {
    btn.setAttribute("aria-pressed", String(!off.has(btn.dataset.game!)));
  }
  const on = GAMES.filter((g) => !off.has(g));
  const bosses = on.reduce((n, g) => n + byGame.get(g)!.length, 0);
  summary.textContent = `${on.length} of ${GAMES.length} games on, ${bosses} bosses`;
});
