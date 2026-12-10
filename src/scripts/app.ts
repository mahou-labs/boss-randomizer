import raw from "../data/bosses.json";
import {
  type Boss,
  type Run,
  type Settings,
  MAX_COUNT,
  MIN_COUNT,
  clampCount,
  decodeRunHash,
  encodeRunHash,
  gamesOf,
  maxRushSize,
  parseBosses,
  parseRun,
  parseSettings,
  pickRush,
  poolFor,
  rerollOne,
} from "../lib/bosses";

const BOSSES = parseBosses(raw);
const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));
const GAMES = gamesOf(BOSSES);
const SETTINGS_KEY = "boss-rush:settings";
const RUN_KEY = "boss-rush:run";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  rush: $<HTMLOListElement>("rush"),
  hint: $("hint"),
  progress: $("progress"),
  progressFill: $("progress-fill"),
  progressText: $("progress-text"),
  poolStats: $("pool-stats"),
  count: $<HTMLOutputElement>("count"),
  countDown: $<HTMLButtonElement>("count-down"),
  countUp: $<HTMLButtonElement>("count-up"),
  spin: $<HTMLButtonElement>("spin"),
  spinLabel: $("spin-label"),
  onePerGame: $<HTMLInputElement>("one-per-game"),
  share: $<HTMLButtonElement>("share"),
  reset: $<HTMLButtonElement>("reset"),
  games: $<HTMLUListElement>("games"),
  gamesAll: $<HTMLButtonElement>("games-all"),
  gamesNone: $<HTMLButtonElement>("games-none"),
  pool: $<HTMLUListElement>("pool"),
  search: $<HTMLInputElement>("pool-search"),
  toast: $("toast"),
};

// ---------- state ----------

type Phase = "idle" | "rolling" | "ready";

let settings: Settings = parseSettings(readJson(SETTINGS_KEY), BOSSES);
let run: Run | undefined = initialRun();
let phase: Phase = run ? "ready" : "idle";

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function initialRun(): Run | undefined {
  const stored = parseRun(readJson(RUN_KEY), BOSSES);
  const shared = decodeRunHash(location.hash, BOSSES);
  if (!shared) return stored;
  const sameRush = stored && stored.bossIds.join() === shared.bossIds.join();
  return sameRush ? stored : shared;
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function saveRun() {
  if (run) {
    localStorage.setItem(RUN_KEY, JSON.stringify(run));
    history.replaceState(null, "", encodeRunHash(run));
  } else {
    localStorage.removeItem(RUN_KEY);
    history.replaceState(null, "", location.pathname + location.search);
  }
}

function currentPool(): Boss[] {
  return poolFor(BOSSES, settings);
}

// ---------- art ----------

function hueOf(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function initials(name: string): string {
  return name
    .split(/[\s,]+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

const loadedImages = new Set<string>();

function preload(url: string): Promise<void> {
  if (loadedImages.has(url)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      loadedImages.add(url);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

/** Renders a boss portrait into `frame`, falling back to a colored monogram. */
function paintArt(frame: HTMLElement, boss: Boss, lazy = false) {
  frame.querySelector(".art, .fallback")?.remove();
  const fallback = () => {
    const div = document.createElement("div");
    div.className = "fallback";
    div.style.setProperty("--hue", String(hueOf(boss.game)));
    div.textContent = initials(boss.name);
    return div;
  };
  if (!boss.image) {
    frame.prepend(fallback());
    return;
  }
  const img = document.createElement("img");
  img.className = "art";
  img.alt = "";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  if (lazy) img.loading = "lazy";
  img.onerror = () => img.replaceWith(fallback());
  img.onload = () => loadedImages.add(img.src);
  img.src = boss.image;
  frame.prepend(img);
}

// ---------- rush cards ----------

type CardState = "rolling" | "pending" | "beaten";

function createSlot(index: number): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "slot";
  li.style.setProperty("--i", String(index));
  li.innerHTML = `
    <div class="card" role="button" tabindex="0">
      <div class="card-frame">
        <button type="button" class="reroll" aria-label="Reroll this boss" title="Reroll this boss">↻</button>
        <span class="stamp" aria-hidden="true">✓</span>
      </div>
      <span class="card-name"></span>
      <span class="card-game"></span>
    </div>`;
  return li;
}

function cardAt(index: number): HTMLElement {
  return ui.rush.children[index].querySelector(".card") as HTMLElement;
}

function setCard(index: number, boss: Boss, state: CardState) {
  const card = cardAt(index);
  card.dataset.state = state;
  if (card.dataset.boss !== boss.id) {
    card.dataset.boss = boss.id;
    paintArt(card.querySelector(".card-frame") as HTMLElement, boss);
  }
  const name = card.querySelector(".card-name") as HTMLElement;
  const game = card.querySelector(".card-game") as HTMLElement;
  if (state === "rolling") {
    name.textContent = "Rolling…";
    game.textContent = "";
    card.removeAttribute("aria-label");
  } else {
    name.textContent = boss.name;
    game.textContent = boss.game;
    card.setAttribute("aria-pressed", String(state === "beaten"));
    card.setAttribute(
      "aria-label",
      `${index + 1}. ${boss.name}, ${boss.game}. ${state === "beaten" ? "Beaten" : "Not beaten yet"}`,
    );
  }
}

function renderRun() {
  ui.rush.replaceChildren();
  if (!run) return;
  run.bossIds.forEach((id, i) => {
    ui.rush.append(createSlot(i));
    setCard(i, BY_ID.get(id)!, run!.beaten[i] ? "beaten" : "pending");
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Flicks through random portraits, slowing down, then lands on `final`. */
async function rollCard(index: number, final: Boss, pool: Boss[], duration: number) {
  const ready = final.image ? preload(final.image) : Promise.resolve();
  if (!reducedMotion.matches) {
    const flicker = pool.filter((b) => !b.image || loadedImages.has(b.image));
    const choices = flicker.length >= 4 ? flicker : pool;
    const start = performance.now();
    let last: Boss | undefined;
    for (;;) {
      const t = (performance.now() - start) / duration;
      if (t >= 1) break;
      let next = choices[Math.floor(Math.random() * choices.length)];
      if (next === last && choices.length > 1)
        next = choices[(choices.indexOf(next) + 1) % choices.length];
      last = next;
      setCard(index, next, "rolling");
      await sleep(45 + 260 * t ** 3);
    }
  }
  await Promise.race([ready, sleep(1500)]);
  setCard(index, final, "pending");
  cardAt(index)
    .querySelector(".card-frame")!
    .animate(
      [
        { transform: "scale(0.92)" },
        { transform: "scale(1.05)", offset: 0.6 },
        { transform: "none" },
      ],
      {
        duration: reducedMotion.matches ? 0 : 500,
        easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
      },
    );
}

async function spin() {
  if (phase === "rolling") return;
  const pool = currentPool();
  const picked = pickRush(pool, settings.count, settings.onePerGame);
  if (picked.length === 0) {
    showToast("No bosses left in the pool. Turn on some games.");
    return;
  }
  const previous = run;
  run = { bossIds: picked.map((b) => b.id), beaten: picked.map(() => false) };
  phase = "rolling";
  render();
  ui.rush.replaceChildren(...picked.map((_, i) => createSlot(i)));
  picked.forEach((b, i) => setCard(i, b, "rolling"));
  await Promise.all(picked.map((b, i) => rollCard(i, b, pool, 900 + i * 380)));
  phase = "ready";
  saveRun();
  render();
  if (picked.length < settings.count) {
    showToast(`Only ${picked.length} bosses fit your filters.`);
  } else if (previous?.beaten.some(Boolean)) {
    showToast("New rush rolled.", "Undo", () => {
      run = previous;
      saveRun();
      renderRun();
      render();
    });
  }
}

async function rerollSlot(index: number) {
  if (phase !== "ready" || !run) return;
  const pool = currentPool();
  const rush = run.bossIds.map((id) => BY_ID.get(id)!);
  const next = rerollOne(pool, rush, index, settings.onePerGame);
  if (!next) {
    showToast("No other boss fits this slot.");
    return;
  }
  phase = "rolling";
  render();
  await rollCard(index, next, pool, 700);
  run.bossIds[index] = next.id;
  run.beaten[index] = false;
  phase = "ready";
  saveRun();
  render();
}

function toggleBeaten(index: number) {
  if (phase !== "ready" || !run) return;
  run.beaten[index] = !run.beaten[index];
  const boss = BY_ID.get(run.bossIds[index])!;
  setCard(index, boss, run.beaten[index] ? "beaten" : "pending");
  if (run.beaten[index] && !reducedMotion.matches) {
    cardAt(index)
      .querySelector(".card-frame")!
      .animate(
        [
          { boxShadow: "0 0 0 0 rgb(48 164 108 / 0.7)" },
          { boxShadow: "0 0 0 18px rgb(48 164 108 / 0)" },
        ],
        { duration: 500, easing: "ease-out" },
      );
  }
  saveRun();
  render();
  if (run.beaten.every(Boolean)) showToast("Boss rush complete. GG!");
}

ui.rush.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const slot = target.closest(".slot");
  if (!slot) return;
  const index = [...ui.rush.children].indexOf(slot);
  if (target.closest(".reroll")) void rerollSlot(index);
  else toggleBeaten(index);
});

ui.rush.addEventListener("keydown", (e) => {
  const card = (e.target as HTMLElement).closest(".card");
  if (!card || e.target !== card || (e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault();
  toggleBeaten([...ui.rush.children].indexOf(card.parentElement!));
});

// ---------- settings panels ----------

function renderGames() {
  const counts = new Map<string, number>();
  for (const b of BOSSES) counts.set(b.game, (counts.get(b.game) ?? 0) + 1);
  ui.games.replaceChildren(
    ...GAMES.map((game) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "game";
      btn.dataset.game = game;
      btn.style.setProperty("--hue", String(hueOf(game)));
      btn.append(game, " ");
      const small = document.createElement("small");
      small.textContent = String(counts.get(game));
      btn.append(small);
      li.append(btn);
      return li;
    }),
  );
}

function renderPool() {
  ui.pool.replaceChildren(
    ...BOSSES.map((boss) => {
      const li = document.createElement("li");
      li.dataset.id = boss.id;
      li.dataset.game = boss.game;
      li.dataset.search = `${boss.name} ${boss.game}`.toLowerCase();
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pool-item";
      btn.title = `Exclude ${boss.name}`;
      const thumb = document.createElement("div");
      thumb.className = "pool-thumb";
      paintArt(thumb, boss, true);
      const meta = document.createElement("div");
      meta.className = "pool-meta";
      const name = document.createElement("strong");
      name.textContent = boss.name;
      const game = document.createElement("span");
      game.textContent = boss.game;
      meta.append(name, game);
      btn.append(thumb, meta);
      li.append(btn);
      return li;
    }),
  );
}

ui.games.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".game");
  if (!btn) return;
  const game = btn.dataset.game!;
  const off = new Set(settings.disabledGames);
  if (off.has(game)) off.delete(game);
  else off.add(game);
  updateSettings({ disabledGames: [...off] });
});

ui.gamesAll.addEventListener("click", () => updateSettings({ disabledGames: [] }));
ui.gamesNone.addEventListener("click", () => updateSettings({ disabledGames: [...GAMES] }));

ui.pool.addEventListener("click", (e) => {
  const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
  if (!li) return;
  const id = li.dataset.id!;
  const excluded = new Set(settings.excludedBosses);
  if (excluded.has(id)) excluded.delete(id);
  else excluded.add(id);
  updateSettings({ excludedBosses: [...excluded] });
});

ui.search.addEventListener("input", () => {
  const q = ui.search.value.trim().toLowerCase();
  for (const li of ui.pool.children as HTMLCollectionOf<HTMLLIElement>) {
    li.hidden = q !== "" && !li.dataset.search!.includes(q);
  }
});

ui.countDown.addEventListener("click", () =>
  updateSettings({ count: clampCount(settings.count - 1) }),
);
ui.countUp.addEventListener("click", () =>
  updateSettings({ count: clampCount(settings.count + 1) }),
);
ui.onePerGame.addEventListener("change", () =>
  updateSettings({ onePerGame: ui.onePerGame.checked }),
);

function updateSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  saveSettings();
  render();
}

// ---------- secondary actions ----------

ui.spin.addEventListener("click", () => void spin());

ui.share.addEventListener("click", async () => {
  if (!run) return;
  const url = new URL(encodeRunHash(run), location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    showToast("Link copied. Anyone with it gets this same rush.");
  } catch {
    showToast("Couldn't copy. The link is in your address bar.");
  }
});

ui.reset.addEventListener("click", () => {
  if (!run) return;
  const before = [...run.beaten];
  run.beaten = run.beaten.map(() => false);
  saveRun();
  renderRun();
  render();
  showToast("Progress reset.", "Undo", () => {
    run!.beaten = before;
    saveRun();
    renderRun();
    render();
  });
});

document.addEventListener("keydown", (e) => {
  const typing = (e.target as HTMLElement).closest("input, textarea, button, [role=button]");
  if (e.code === "Space" && !typing && !e.repeat) {
    e.preventDefault();
    void spin();
  }
});

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(message: string, actionLabel?: string, action?: () => void) {
  ui.toast.replaceChildren(message);
  if (actionLabel && action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = actionLabel;
    btn.onclick = () => {
      action();
      ui.toast.classList.remove("show");
    };
    ui.toast.append(btn);
  }
  ui.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove("show"), actionLabel ? 6000 : 3000);
}

// ---------- render ----------

function render() {
  const pool = currentPool();
  const off = new Set(settings.disabledGames);
  const excluded = new Set(settings.excludedBosses);
  const rolling = phase === "rolling";

  const enabledGames = GAMES.length - off.size;
  ui.poolStats.textContent = `${pool.length} of ${BOSSES.length} bosses in the pool, from ${enabledGames} of ${GAMES.length} games`;

  ui.count.value = String(settings.count);
  ui.countDown.disabled = settings.count <= MIN_COUNT;
  ui.countUp.disabled = settings.count >= MAX_COUNT;
  ui.onePerGame.checked = settings.onePerGame;

  const fits = maxRushSize(pool, settings.onePerGame);
  ui.spin.disabled = rolling || fits === 0;
  ui.spin.classList.toggle("busy", rolling);
  ui.spinLabel.textContent = rolling ? "Rolling…" : run ? "Spin again" : "Spin boss rush";
  ui.share.disabled = !run || rolling;
  ui.reset.disabled = !run || rolling || !run.beaten.some(Boolean);
  ui.rush.toggleAttribute("aria-busy", rolling);

  ui.hint.hidden = Boolean(run);
  const beaten = run ? run.beaten.filter(Boolean).length : 0;
  const total = run?.bossIds.length ?? 0;
  ui.progress.hidden = !run || rolling;
  ui.progress.classList.toggle("done", total > 0 && beaten === total);
  ui.progressFill.style.width = total ? `${(beaten / total) * 100}%` : "0";
  ui.progressText.textContent =
    total && beaten === total ? "Rush complete!" : `${beaten} / ${total} beaten`;

  for (const btn of ui.games.querySelectorAll<HTMLButtonElement>(".game")) {
    btn.setAttribute("aria-pressed", String(!off.has(btn.dataset.game!)));
  }
  for (const li of ui.pool.children as HTMLCollectionOf<HTMLLIElement>) {
    li.toggleAttribute("data-off", off.has(li.dataset.game!));
    const isExcluded = excluded.has(li.dataset.id!);
    const btn = li.firstElementChild as HTMLButtonElement;
    btn.setAttribute("aria-pressed", String(isExcluded));
    btn.title = `${isExcluded ? "Include" : "Exclude"} ${li.querySelector("strong")!.textContent}`;
  }
}

renderGames();
renderPool();
renderRun();
render();
if (run) saveRun();

// Warm a handful of portraits so the first spin flickers through real art.
const warm = () => {
  const urls = currentPool()
    .map((b) => b.image)
    .filter((u): u is string => Boolean(u));
  for (let i = 0; i < Math.min(30, urls.length); i++) {
    void preload(urls[Math.floor(Math.random() * urls.length)]);
  }
};
if ("requestIdleCallback" in window) requestIdleCallback(warm);
else setTimeout(warm, 500);
