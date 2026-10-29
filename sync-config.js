// Deployment settings for contributor mode. Update after the site is deployed, and keep
// the site origin in manifest.json host_permissions in step with siteUrl.
self.CDC_SYNC_CONFIG = {
  siteUrl: "https://cdc-board.vercel.app",
  // Same value as NEXT_PUBLIC_VAPID_PUBLIC_KEY on the site; empty disables extension push.
  vapidPublicKey: "BE1R6kh5chI0-W9X2XQoWJmSgdpNg3DSpAO3RTcYxTee5kdzoK7LnxsHtpRFf5HzY5tJ0XQto-_X2chgwl8DOsQ",
};
