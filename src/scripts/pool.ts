import { BOSSES, GAMES, onSettings, paintArt, settings, updateSettings } from "./store";

const list = document.getElementById("pool") as HTMLUListElement;
const search = document.getElementById("pool-search") as HTMLInputElement;
const gameFilter = document.getElementById("pool-game") as HTMLSelectElement;
const summary = document.getElementById("pool-summary")!;
const empty = document.getElementById("pool-empty")!;
const clearExcluded = document.getElementById("pool-clear") as HTMLButtonElement;

gameFilter.append(
  ...GAMES.map((g) => {
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = g;
    return opt;
  }),
);

list.replaceChildren(
  ...BOSSES.map((boss) => {
    const li = document.createElement("li");
    li.dataset.id = boss.id;
    li.dataset.game = boss.game;
    li.dataset.search = `${boss.name} ${boss.game}`.toLowerCase();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pool-item";
    const thumb = document.createElement("div");
    thumb.className = "pool-thumb";
    paintArt(thumb, boss, "thumb", true);
    const meta = document.createElement("div");
    meta.className = "pool-meta";
    const name = document.createElement("strong");
    name.textContent = boss.name;
    const game = document.createElement("span");
    game.textContent = boss.game;
    meta.append(name, game);
    btn.append(thumb, meta);
    li.append(btn);
    // A sibling of the button, since a link can't sit inside one.
    if (boss.wiki) {
      const wiki = document.createElement("a");
      wiki.className = "pool-wiki";
      wiki.href = boss.wiki;
      wiki.target = "_blank";
      wiki.rel = "noopener";
      wiki.textContent = "↗";
      wiki.title = wiki.ariaLabel = `${boss.name} on the wiki`;
      li.append(wiki);
    }
    return li;
  }),
);

list.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  // The wiki link opens in a new tab and leaves the boss as it was.
  if (target.closest(".pool-wiki")) return;
  const li = target.closest<HTMLLIElement>("li[data-id]");
  if (!li) return;
  const id = li.dataset.id!;
  const excluded = new Set(settings.excludedBosses);
  if (excluded.has(id)) excluded.delete(id);
  else excluded.add(id);
  updateSettings({ excludedBosses: [...excluded] });
});

clearExcluded.addEventListener("click", () => updateSettings({ excludedBosses: [] }));

function filter() {
  const q = search.value.trim().toLowerCase();
  const game = gameFilter.value;
  let shown = 0;
  for (const li of list.children as HTMLCollectionOf<HTMLLIElement>) {
    li.hidden =
      (q !== "" && !li.dataset.search!.includes(q)) || (game !== "" && li.dataset.game !== game);
    if (!li.hidden) shown++;
  }
  empty.hidden = shown > 0;
}
search.addEventListener("input", filter);
gameFilter.addEventListener("change", filter);

onSettings(() => {
  const off = new Set(settings.disabledGames);
  const excluded = new Set(settings.excludedBosses);
  for (const li of list.children as HTMLCollectionOf<HTMLLIElement>) {
    li.toggleAttribute("data-off", off.has(li.dataset.game!));
    const isExcluded = excluded.has(li.dataset.id!);
    const btn = li.firstElementChild as HTMLButtonElement;
    btn.setAttribute("aria-pressed", String(isExcluded));
    btn.title = `${isExcluded ? "Include" : "Exclude"} ${li.querySelector("strong")!.textContent}`;
  }
  summary.textContent = `${excluded.size} excluded by hand`;
  clearExcluded.disabled = excluded.size === 0;
});
