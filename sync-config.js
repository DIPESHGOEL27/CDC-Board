// Deployment settings for contributor mode. Update after the site is deployed, and keep
// the site origin in manifest.json host_permissions in step with siteUrl.
self.CDC_SYNC_CONFIG = {
  siteUrl: "https://cdc-board.vercel.app",
  // Same value as NEXT_PUBLIC_VAPID_PUBLIC_KEY on the site; empty disables extension push.
  vapidPublicKey: "",
};
