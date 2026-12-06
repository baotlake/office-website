/**
 * Permission for device fonts (Local Font Access API), kept apart from
 * local-fonts.ts so every page can ask for it without loading the catalog
 * code. Device fonts are on by default, but the browser shows its prompt only
 * in response to a user gesture: LocalFontsCard explains them and asks.
 */

type FontQueryWindow = Window & { queryLocalFonts?: () => Promise<unknown[]> };

export function localFontsSupported() {
  return (
    typeof window !== "undefined" &&
    typeof (window as FontQueryWindow).queryLocalFonts === "function"
  );
}

/** "granted" | "prompt" | "denied" | "unsupported" */
export async function localFontsPermission(): Promise<string> {
  if (!localFontsSupported()) return "unsupported";
  try {
    const status = await navigator.permissions.query({ name: "local-fonts" as PermissionName });
    return status.state;
  } catch {
    return "prompt";
  }
}

/** Calls `onChange` with the permission state whenever it changes. */
export function watchLocalFontsPermission(onChange: (state: string) => void): () => void {
  if (!localFontsSupported()) return () => {};
  let status: PermissionStatus | null = null;
  let stopped = false;
  const listener = () => onChange(status!.state);
  navigator.permissions
    .query({ name: "local-fonts" as PermissionName })
    .then((result) => {
      if (stopped) return;
      status = result;
      status.addEventListener("change", listener);
    })
    .catch(() => {});
  return () => {
    stopped = true;
    status?.removeEventListener("change", listener);
  };
}

let pendingPrompt: Promise<unknown> | null = null;

/** Records a request that may show the permission prompt. */
export function trackFontPrompt<T>(request: Promise<T>): Promise<T> {
  pendingPrompt = request;
  const clear = () => {
    if (pendingPrompt === request) pendingPrompt = null;
  };
  request.then(clear, clear);
  return request;
}

export function fontPromptPending() {
  return pendingPrompt !== null;
}

/**
 * Resolves once a permission prompt this page started has been answered, or
 * after `limit` ms: a document opened by the click that asked waits for the
 * answer, so it can use the fonts right away.
 */
export function whenFontPromptSettled(limit = 15000): Promise<void> {
  if (!pendingPrompt) return Promise.resolve();
  return Promise.race([
    pendingPrompt.then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => setTimeout(resolve, limit)),
  ]);
}

const CARD_DISMISSED_KEY = "office-local-fonts-card-dismissed";
const CARD_SNOOZE = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether to offer device fonts (LocalFontsCard): supported, wanted, not yet
 * asked, and "Not now" was not chosen in the last 30 days.
 */
export async function shouldOfferLocalFonts(wanted: boolean): Promise<boolean> {
  if (!wanted || !localFontsSupported()) return false;
  try {
    const dismissed = Number(localStorage.getItem(CARD_DISMISSED_KEY) || 0);
    if (Date.now() - dismissed < CARD_SNOOZE) return false;
  } catch {
    return false;
  }
  return (await localFontsPermission()) === "prompt";
}

export function snoozeLocalFontsOffer() {
  try {
    localStorage.setItem(CARD_DISMISSED_KEY, String(Date.now()));
  } catch {
    // shown again next time
  }
}
