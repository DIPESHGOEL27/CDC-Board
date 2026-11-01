"use client";

import { useSyncExternalStore } from "react";
import { AlertsTip } from "./AlertsTip";
import { EasyErpTip } from "./EasyErpTip";
import { ExtensionPrompt } from "./ExtensionPrompt";

const noSubscription = () => () => {};
// Phones can't run Chrome extensions; there the useful step is turning on alerts.
const deviceKind = () => (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? "phone" : "computer");

/** One tip for this device: alerts on a phone; on a computer, the extension until it's connected, then EasyERP. */
export function HomeTips({ hasExtension }: { hasExtension: boolean }) {
  const device = useSyncExternalStore(noSubscription, deviceKind, () => null);
  if (device === "phone") return <AlertsTip />;
  if (device === "computer") return hasExtension ? <EasyErpTip /> : <ExtensionPrompt />;
  return null;
}
