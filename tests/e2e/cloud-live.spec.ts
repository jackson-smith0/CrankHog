// Opt-in: two Mac app profiles on one account, against a Supabase stack running
// on this machine (never the hosted project). Start it, build, then run:
//
//   npx supabase start
//   npm run build
//   CRANKHOG_LIVE_SUPABASE=1 npx playwright test tests/e2e/cloud-live.spec.ts
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp, type Launched } from './launch'

test.skip(!process.env.CRANKHOG_LIVE_SUPABASE, 'opt-in: needs a local Supabase (npx supabase start)')

function stack(): { url: string; key: string; mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY!, mail: s.MAILPIT_URL! }
}

async function codeFor(mail: string, email: string, after: number): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages?: { ID: string; Created: string }[] }
    const m = (list.messages ?? []).find((x) => Date.parse(x.Created) >= after - 1000)
    if (m) {
      const msg = (await (await fetch(`${mail}/api/v1/message/${m.ID}`)).json()) as { Text?: string }
      const code = /\b(\d{6})\b/.exec(msg.Text ?? '')?.[1]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no code for ${email}`)
}

async function signIn(page: Page, mail: string, email: string): Promise<void> {
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Account' }).click()
  await page.getByLabel('Email').fill(email)
  // signing up agrees to the Community terms (asked only on a device that hasn't agreed yet)
  const terms = page.getByTestId('cloud-agree-terms')
  if (await terms.count()) await terms.check()
  const at = Date.now()
  await page.getByTestId('cloud-send-code').click()
  await page.getByLabel('Code').fill(await codeFor(mail, email, at))
  await page.getByTestId('cloud-verify').click()
  await expect(page.getByTestId('cloud-signed-in')).toContainText(email)
  await expect(page.getByTestId('cloud-sync-status')).toContainText('Up to date', { timeout: 30_000 })
}

const ride = {
  id: 'cloud-e2e-1',
  name: 'Synced from the other Mac',
  kind: 'free',
  simulated: false,
  startedAt: Date.now() - 3_600_000,
  endedAt: Date.now(),
  movingS: 3600,
  elapsedS: 3600,
  kj: 700,
  tss: 60,
  intensityFactor: 0.75,
  np: 200,
  avgPower: 190,
  mmp: [],
  laps: [],
  powerZonesS: [],
  hrZonesS: [],
  athlete: { ftpW: 250, weightKg: 75 },
  createdAt: Date.now(),
  updatedAt: Date.now(),
}

let a: Launched | null = null
let b: Launched | null = null
test.afterAll(async () => {
  await a?.close()
  await b?.close()
})

test('a ride, a key and a FIT file made on one Mac show up on another', async () => {
  test.setTimeout(180_000)
  const s = stack()
  const env = { CRANKHOG_CLOUD_URL: s.url, CRANKHOG_CLOUD_KEY: s.key }
  const email = `mac-${Date.now().toString(36)}@crankhog.test`

  a = await launchApp({ env })
  await a.page.evaluate(async (r) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('freegaz')
      req.onsuccess = () => {
        const tx = req.result.transaction('rides', 'readwrite')
        tx.objectStore('rides').put(r)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })
    await window.crankhog.invoke('strava.setApp', { clientId: '12345', clientSecret: 'e2eTestSecretOnly0000000' })
  }, ride)
  const rides = join(a.userData, 'Documents', 'CrankHog', 'Rides')
  mkdirSync(rides, { recursive: true })
  writeFileSync(join(rides, '2026-11-29 1405 - Synced.fit'), Buffer.from([0x0e, 0x10, 0x01, 0x02]))
  await signIn(a.page, s.mail, email)

  b = await launchApp({ env })
  await signIn(b.page, s.mail, email)
  // the ride
  await b.page.getByRole('link', { name: 'History', exact: true }).click()
  await expect(b.page.getByText('Synced from the other Mac')).toBeVisible({ timeout: 15_000 })
  // the Strava app (a secret, through Vault)
  expect(await b.page.evaluate(() => window.crankhog.invoke('strava.status', {}))).toEqual(expect.objectContaining({ configured: true, clientId: '12345' }))
  // the FIT file
  const fit = join(b.userData, 'Documents', 'CrankHog', 'Rides', '2026-11-29 1405 - Synced.fit')
  expect(existsSync(fit)).toBe(true)
  expect([...readFileSync(fit)]).toEqual([0x0e, 0x10, 0x01, 0x02])
})
