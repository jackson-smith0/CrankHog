import { expect, test, type Page } from '@playwright/test'
import { launchApp, type Launched } from './launch'

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
})
test.afterAll(async () => {
  await ctx?.close()
})

/**
 * An FTP of 250 W, one ride of 2×20 min at 97.5 % of it with its 1 Hz power,
 * and a bare ride with no streams (older versions and imports have those).
 */
async function seed(page: Page) {
  await page.evaluate(async () => {
    const DAY = 86_400_000
    const startedAt = Date.now() - 2 * DAY
    const power: number[] = []
    for (const [s, w] of [[600, 150], [1200, 244], [300, 135], [1200, 244], [600, 125]] as const) for (let i = 0; i < s; i++) power.push(w)
    const n = power.length
    const f32 = (v: number) => new Float32Array(n).fill(v)
    const ts = new Float64Array(n).map((_, i) => startedAt + (i + 1) * 1000)
    const ride = (id: string, name: string, at: number, avgPower: number | null, mmp: { durationS: number; watts: number }[]) => ({
      id, name, kind: 'workout', simulated: false, startedAt: at, endedAt: at + n * 1000, movingS: n, elapsedS: n, kj: 700, tss: 90, intensityFactor: 0.9, np: 225,
      avgPower, mmp, laps: [], powerZonesS: [], hrZonesS: [], athlete: { ftpW: 250, weightKg: 72 }, createdAt: at, updatedAt: at,
    })
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('freegaz')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['rides', 'rideStreams', 'ftpHistory'], 'readwrite')
      tx.objectStore('ftpHistory').put({ date: startedAt - 30 * DAY, ftpW: 250, source: 'manual' })
      tx.objectStore('rides').put(ride('threshold', 'Threshold 2×20', startedAt, 200, [{ durationS: 300, watts: 244 }, { durationS: 1200, watts: 244 }, { durationS: 3600, watts: 215 }]))
      tx.objectStore('rides').put(ride('bare', 'Old import', startedAt - DAY, 180, []))
      tx.objectStore('rideStreams').put({
        rideId: 'threshold', length: n, ts, power: Float32Array.from(power), cadence: f32(90), hr: f32(140), speed: f32(9), distance: f32(0), altitude: f32(NaN), grade: f32(NaN),
        targetW: f32(NaN), lrBalance: f32(NaN), coreTemp: f32(NaN), skinTemp: f32(NaN), smo2: f32(NaN), lap: new Uint16Array(n), rr: new Float32Array(0), rrOffsets: new Uint32Array(n + 1),
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
}

test('the Fitness tab scores past rides into training levels and draws power skills; Home shows both', async () => {
  const { page } = ctx
  await seed(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fitness', exact: true }).click()

  const levels = page.getByTestId('progression')
  await expect(levels).toBeVisible()
  await expect(levels).toContainText('Training levels')
  await expect(levels).toContainText('Based on 250 W FTP')
  // 2×20 at threshold takes threshold from 1 well up the scale
  await expect.poll(async () => Number((await levels.getByTestId('level-threshold').getAttribute('aria-label'))?.split(' ').at(-1))).toBeGreaterThan(2)
  await expect(page.getByTestId('contributions')).toContainText('Threshold 2×20')
  await expect(page.getByTestId('contributions')).toContainText('Threshold 1.0 →')
  // the ride with power but no streams is not scored, says why, and isn't "still to score" forever
  await expect(page.getByTestId('levels-left-out')).toHaveText('1 ride not scored: no second-by-second power was saved with it.')
  await expect(levels.getByRole('status')).toHaveCount(0)

  // no weight set yet: power skills ask for one instead of using 75 kg
  const skills = page.getByTestId('power-skills')
  await expect(page.getByTestId('power-skills-weight')).toHaveText('Power skills are W/kg, so they need your weight. Set your weight in Settings, and your ride with power from the last 90 days counts.')
  await expect(page.getByTestId('power-bests')).toHaveCount(0)
  // standards can be chosen, and cleared again
  await skills.getByRole('radio', { name: "Men's standards", exact: true }).click()
  await expect(skills).toContainText("(men's)")
  await page.getByRole('link', { name: 'Set your weight in Settings' }).click()
  await expect(page.getByRole('radio', { name: "Men's", exact: true })).toHaveAttribute('aria-checked', 'true')
  const weight = page.getByRole('spinbutton', { name: 'Weight' })
  await expect(weight).toHaveValue('')
  await weight.fill('72')
  await weight.press('Tab')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fitness', exact: true }).click()
  await expect(page.getByTestId('power-skills-weight')).toHaveCount(0)
  await expect(skills.getByRole('img', { name: /Power skills/ })).toBeVisible()
  await expect(page.getByTestId('power-bests')).toContainText('3.39 W/kg')

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByTestId('home-progress')).toBeVisible()
  await expect(page.getByTestId('home-progress')).toContainText('Training levels')

  // the ride itself says what it did
  await page.goto(page.url().replace(/#.*$/, '#/history/threshold'))
  await expect(page.getByTestId('ride-levels')).toContainText('Threshold')
  await expect(page.getByTestId('ride-levels')).toContainText('Effect on your levels')

  // a ride with no streams says why it isn't scored, not that it is being scored
  await page.goto(page.url().replace(/#.*$/, '#/history/bare'))
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
  await expect(page.getByTestId('ride-levels-why')).toContainText('none was saved with this ride')
  await expect(page.getByTestId('ride-levels')).not.toContainText('Scoring this ride')
  await expect(page.getByTestId('ride-levels')).not.toContainText('no FTP was set')

  // Not set clears the standards choice
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Athlete & FTP' }).click()
  await page.getByRole('radio', { name: 'Not set', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fitness', exact: true }).click()
  await expect(page.getByTestId('power-skills')).not.toContainText("(men's)")
  await expect(page.getByTestId('power-skills').getByRole('radio', { name: 'Not set', exact: true })).toHaveAttribute('aria-checked', 'true')
})
