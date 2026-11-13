"use client";

import { useSyncExternalStore } from "react";
import { EasyErpTip } from "./EasyErpTip";
import { ExtensionPrompt } from "./ExtensionPrompt";
import { installKind, isPhone, subscribeInstall } from "./install";
import { InstallTip } from "./InstallTip";
import { useDismissed } from "./useDismissed";

const noSubscription = () => () => {};
// Phones can't run Chrome extensions; there the useful steps are installing the app and turning on alerts.
const deviceKind = () => (isPhone() ? "phone" : "computer");

/** On a phone: install the app (on iPhone, alerts need it). Alerts themselves are the bar on every page. */
function PhoneTips() {
  const install = useSyncExternalStore(subscribeInstall, installKind, () => null);
  const [installHidden, hideInstall] = useDismissed("cdc.installTipHidden");
  return install && !installHidden ? <InstallTip kind={install} onDismiss={hideInstall} /> : null;
}

/** One tip for this device: on a phone, the app and alerts; on a computer, the extension until it's connected, then EasyERP. */
export function HomeTips({ hasExtension }: { hasExtension: boolean }) {
  const device = useSyncExternalStore(noSubscription, deviceKind, () => null);
  if (device === "phone") return <PhoneTips />;
  if (device === "computer") return hasExtension ? <EasyErpTip /> : <ExtensionPrompt />;
  return null;
}
