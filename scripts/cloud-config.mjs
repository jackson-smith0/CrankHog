// CrankHog's cloud project (Supabase) for release builds: its URL and
// publishable key. The key is public by design (row-level security and Vault
// do the guarding), but it stays out of this public repo like the Google app.
//
// Stored once per Mac in the login keychain:
//   security add-generic-password -U -s crankhog-supabase -a url -w
//   security add-generic-password -U -s crankhog-supabase -a key -w
// CRANKHOG_SUPABASE_URL and CRANKHOG_SUPABASE_KEY override it. Without either,
// the build has no Account tab and no sync; nothing else changes.

export const CLOUD_KEYCHAIN_SERVICE = 'crankhog-supabase'

const URL_RE = /^https:\/\/[a-z0-9-]+\.supabase\.co$|^http:\/\/(127\.0\.0\.1|localhost):\d+$/
/** The bare project URL: the dashboard also offers the REST endpoint (…/rest/v1/), which works too once trimmed. */
const projectUrl = (url) => url.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')

/** The cloud project for the build, from the environment when both are set, else the keychain. */
export function resolveCloudConfig(env, readKeychain) {
  const fromEnv = env.CRANKHOG_SUPABASE_URL?.trim() && env.CRANKHOG_SUPABASE_KEY?.trim()
  const source = fromEnv ? 'environment' : 'keychain'
  const url = projectUrl((fromEnv ? env.CRANKHOG_SUPABASE_URL : readKeychain('url')) ?? '')
  const key = (fromEnv ? env.CRANKHOG_SUPABASE_KEY : readKeychain('key'))?.trim() ?? ''
  if (!url && !key) return { ok: false, missing: true, error: `No cloud project in the ${source}.` }
  if (!url || !key) return { ok: false, missing: false, error: `The cloud project's ${!url ? 'URL' : 'key'} is missing from the ${source}.` }
  if (!URL_RE.test(url)) return { ok: false, missing: false, error: `The cloud URL in the ${source} doesn't look like a Supabase project URL (https://<project>.supabase.co).` }
  return { ok: true, source, config: { url, key } }
}
