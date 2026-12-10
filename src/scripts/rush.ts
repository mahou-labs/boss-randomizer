import {
  type Boss,
  type Run,
  MAX_COUNT,
  MIN_COUNT,
  clampCount,
  decodeRunHash,
  encodeRunHash,
  maxRushSize,
  parseRun,
  pickRush,
  rerollOne,
} from "../lib/bosses";
import {
  BOSSES,
  BY_ID,
  GAMES,
  artUrl,
  currentPool,
  loadedImages,
  onSettings,
  paintArt,
  preload,
  readJson,
  reducedMotion,
  settings,
  showToast,
  updateSettings,
} from "./store";

const RUN_KEY = "boss-rush:run";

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
};

// ---------- run state ----------

type Phase = "idle" | "rolling" | "ready";

let run: Run | undefined = initialRun();
let phase: Phase = run ? "ready" : "idle";

function initialRun(): Run | undefined {
  const stored = parseRun(readJson(RUN_KEY), BOSSES);
  const shared = decodeRunHash(location.hash, BOSSES);
  if (!shared) return stored;
  const sameRush = stored && stored.bossIds.join() === shared.bossIds.join();
  return sameRush ? stored : shared;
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

// ---------- cards ----------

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
      <a class="card-wiki" target="_blank" rel="noopener" hidden>Wiki ↗</a>
    </div>`;
  return li;
}

function cardAt(index: number): HTMLElement {
  return ui.rush.children[index].querySelector(".card") as HTMLElement;
}

function frameAt(index: number): HTMLElement {
  return cardAt(index).querySelector(".card-frame") as HTMLElement;
}

function setCard(index: number, boss: Boss, state: CardState) {
  const card = cardAt(index);
  card.dataset.state = state;
  if (card.dataset.boss !== boss.id) {
    card.dataset.boss = boss.id;
    paintArt(frameAt(index), boss, "card");
  }
  const name = card.querySelector(".card-name") as HTMLElement;
  const game = card.querySelector(".card-game") as HTMLElement;
  const wiki = card.querySelector(".card-wiki") as HTMLAnchorElement;
  wiki.hidden = state === "rolling" || !boss.wiki;
  if (boss.wiki) {
    wiki.href = boss.wiki;
    wiki.setAttribute("aria-label", `${boss.name} on the wiki`);
  }
  if (state === "rolling") {
    name.textContent = "Rolling…";
    game.textContent = "";
    card.removeAttribute("aria-label");
    card.removeAttribute("title");
  } else {
    name.textContent = boss.name;
    card.title = `${boss.name} · ${boss.game}`;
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
  const ready = final.image ? preload(artUrl(final.image, "card")) : Promise.resolve();
  if (!reducedMotion.matches) {
    const flicker = pool.filter((b) => !b.image || loadedImages.has(artUrl(b.image, "card")));
    const choices = flicker.length >= 4 ? flicker : pool;
    const start = performance.now();
    let last: Boss | undefined;
    for (;;) {
      const t = (performance.now() - start) / duration;
      if (t >= 1) break;
      let next = choices[Math.floor(Math.random() * choices.length)];
      if (next === last && choices.length > 1) {
        next = choices[(choices.indexOf(next) + 1) % choices.length];
      }
      last = next;
      setCard(index, next, "rolling");
      await sleep(45 + 260 * t ** 3);
    }
  }
  await Promise.race([ready, sleep(1500)]);
  setCard(index, final, "pending");
  frameAt(index).animate(
    [
      { transform: "scale(0.92)" },
      { transform: "scale(1.05)", offset: 0.6 },
      { transform: "none" },
    ],
    { duration: reducedMotion.matches ? 0 : 500, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
  );
}

/** Keeps the card that just landed in view when the rush scrolls sideways. */
function follow(index: number) {
  const slot = ui.rush.children[index] as HTMLElement | undefined;
  if (!slot || ui.rush.scrollWidth <= ui.rush.clientWidth) return;
  const overflow = slot.getBoundingClientRect().right - ui.rush.getBoundingClientRect().right;
  const left = ui.rush.scrollLeft + overflow + 32;
  if (left > ui.rush.scrollLeft) {
    ui.rush.scrollTo({ left, behavior: reducedMotion.matches ? "auto" : "smooth" });
  }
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
  ui.rush.scrollTo({ left: 0 });
  await Promise.all(
    picked.map((b, i) => rollCard(i, b, pool, 900 + i * 380).then(() => follow(i))),
  );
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
  setCard(index, BY_ID.get(run.bossIds[index])!, run.beaten[index] ? "beaten" : "pending");
  if (run.beaten[index] && !reducedMotion.matches) {
    frameAt(index).animate(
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

// ---------- events ----------

ui.rush.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const slot = target.closest(".slot");
  // The wiki link opens in a new tab and leaves the card as it was.
  if (!slot || target.closest(".card-wiki")) return;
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

ui.countDown.addEventListener("click", () =>
  updateSettings({ count: clampCount(settings.count - 1) }),
);
ui.countUp.addEventListener("click", () =>
  updateSettings({ count: clampCount(settings.count + 1) }),
);
ui.onePerGame.addEventListener("change", () =>
  updateSettings({ onePerGame: ui.onePerGame.checked }),
);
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
  const busy = (e.target as HTMLElement).closest("input, textarea, button, a, [role=button]");
  if (e.code === "Space" && !busy && !e.repeat) {
    e.preventDefault();
    void spin();
  }
});

// ---------- render ----------

function render() {
  const pool = currentPool();
  const rolling = phase === "rolling";
  const enabledGames = GAMES.length - settings.disabledGames.length;
  ui.poolStats.textContent = `${pool.length} bosses from ${enabledGames} of ${GAMES.length} games`;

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
}

renderRun();
onSettings(render);
if (run) saveRun();

// Warm a handful of portraits so the first spin flickers through real art.
const warm = () => {
  const urls = currentPool()
    .filter((b) => b.image)
    .map((b) => artUrl(b.image!, "card"));
  for (let i = 0; i < Math.min(30, urls.length); i++) {
    void preload(urls[Math.floor(Math.random() * urls.length)]);
  }
};
if ("requestIdleCallback" in window) requestIdleCallback(warm);
else setTimeout(warm, 500);
