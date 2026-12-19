// Secrets (`wrangler secret put …`, or .dev.vars locally). Optional: the app
// reports "not configured" honestly when one is missing.
interface Env {
  readonly VAPID_PRIVATE_KEY?: string;
  readonly NASA_FIRMS_MAP_KEY?: string;
}
