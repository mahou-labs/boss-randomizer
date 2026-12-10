import raw from "../data/bosses.json";
import {
  type Boss,
  type Settings,
  gamesOf,
  parseBosses,
  parseSettings,
  poolFor,
  sizedImage,
} from "../lib/bosses";

export const BOSSES = parseBosses(raw);
export const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));
export const GAMES = gamesOf(BOSSES);
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const SETTINGS_KEY = "boss-rush:settings";

export function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** Settings shared by every tab. Each page re-renders through `onSettings`. */
export let settings: Settings = parseSettings(readJson(SETTINGS_KEY), BOSSES);
const listeners: Array<() => void> = [];

export function onSettings(fn: () => void) {
  listeners.push(fn);
  fn();
}

export function updateSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  for (const fn of listeners) fn();
}

// Another tab changed the settings.
addEventListener("storage", (e) => {
  if (e.key !== SETTINGS_KEY) return;
  settings = parseSettings(readJson(SETTINGS_KEY), BOSSES);
  for (const fn of listeners) fn();
});

export function currentPool(): Boss[] {
  return poolFor(BOSSES, settings);
}

// ---------- art ----------

export function hueOf(text: string): number {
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

export const loadedImages = new Set<string>();

export function preload(url: string): Promise<void> {
  if (loadedImages.has(url)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      loadedImages.add(url);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

/** Request widths, about twice each tile's CSS size so portraits stay sharp on dense screens. */
const ART_WIDTH = { card: 480, thumb: 320, face: 96 } as const;
export type ArtSize = keyof typeof ART_WIDTH;

export function artUrl(image: string, size: ArtSize): string {
  return sizedImage(image, ART_WIDTH[size]);
}

/**
 * Renders a boss portrait into `frame`, falling back to a colored monogram.
 * Boss images keep the default referrer policy: Fandom's CDN answers 403 without a Referer.
 */
export function paintArt(frame: HTMLElement, boss: Boss, size: ArtSize, lazy = false) {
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
  if (lazy) img.loading = "lazy";
  const original = boss.image;
  const src = artUrl(original, size);
  // Fandom can answer 503 while it makes a size for the first time: try the original first.
  let triedOriginal = src === original;
  img.onerror = () => {
    if (triedOriginal) return img.replaceWith(fallback());
    triedOriginal = true;
    img.src = original;
  };
  img.onload = () => loadedImages.add(src);
  img.src = src;
  frame.prepend(img);
}

// ---------- chrome shared by every tab ----------

const toast = document.getElementById("toast")!;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, actionLabel?: string, action?: () => void) {
  toast.replaceChildren(message);
  if (actionLabel && action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = actionLabel;
    btn.onclick = () => {
      action();
      toast.classList.remove("show");
    };
    toast.append(btn);
  }
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), actionLabel ? 6000 : 3000);
}

onSettings(() => {
  const pool = currentPool();
  const enabledGames = GAMES.length - settings.disabledGames.length;
  document.getElementById("tab-games-count")!.textContent = `${enabledGames}/${GAMES.length}`;
  document.getElementById("tab-bosses-count")!.textContent = String(pool.length);
});
