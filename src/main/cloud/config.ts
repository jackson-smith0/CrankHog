// The cloud project this build talks to. electron.vite.config fills it in from
// CRANKHOG_SUPABASE_URL / CRANKHOG_SUPABASE_KEY at build time (CI secrets and
// the release keychain, never committed). The publishable key is public by
// design: row-level security and Vault do the guarding. Dev and test runs may
// point at a local stack with CRANKHOG_CLOUD_URL / CRANKHOG_CLOUD_KEY instead.
import { app } from 'electron'
import type { CloudConfig } from '@cloud/api'
import { env } from '../env'

declare const __CRANKHOG_CLOUD__: CloudConfig | null | undefined

export function cloudConfig(): CloudConfig | null {
  const url = process.env.CRANKHOG_CLOUD_URL
  const key = process.env.CRANKHOG_CLOUD_KEY
  if ((env.isTest || !app.isPackaged) && url && key) return { url, key }
  const built = typeof __CRANKHOG_CLOUD__ === 'undefined' ? null : __CRANKHOG_CLOUD__
  return built?.url && built.key ? built : null
}
