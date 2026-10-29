import { getAuth } from "../lib/auth";

// Only for `auth generate` (it needs an exported instance); the app uses getAuth().
export const auth = getAuth();
