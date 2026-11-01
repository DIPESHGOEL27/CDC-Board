// Installing CDC Board as an app on a phone: Chrome's own install prompt, or the steps on iPhone and in browsers
// without one. A small store, read with useSyncExternalStore(subscribeInstall, installKind, () => null).

type InstallPrompt = Event & { prompt(): Promise<void> };
type WithEarlyPrompt = Window & { __cdcInstallPrompt?: InstallPrompt };
export type InstallKind = "prompt" | "ios" | "menu";

let deferred: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

if (typeof window !== "undefined") {
  // Caught by the root layout's script if it came before this module loaded.
  deferred = (window as WithEarlyPrompt).__cdcInstallPrompt ?? null;
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!isPhone()) return; // computers keep the browser's own install button
    event.preventDefault(); // offered from the home page tip and the menu instead of Chrome's banner
    deferred = event as InstallPrompt;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    emit();
  });
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How this phone can install the app, or null: already installed, not a phone, or nothing to offer yet. */
export function installKind(): InstallKind | null {
  if (installed || !isPhone() || isStandalone()) return null;
  if (deferred) return "prompt";
  if (isIos()) return "ios";
  // Chrome and Samsung Internet offer their prompt as an event once the app isn't installed; others use their menu.
  return "onbeforeinstallprompt" in window ? null : "menu";
}

/** Shows the browser's install dialog. Each offer can be shown once; Chrome makes a new one on a later visit. */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  if (!event) return;
  deferred = null;
  (window as WithEarlyPrompt).__cdcInstallPrompt = undefined;
  emit();
  await event.prompt().catch(() => undefined);
}
