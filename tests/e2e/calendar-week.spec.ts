import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp, type Launched } from './launch'

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
})
test.afterAll(async () => {
  await ctx?.close()
})

const pad = (n: number) => String(n).padStart(2, '0')
const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** The day `n` days after the Monday of `d`'s week. */
const fromMonday = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + n)

const LONG = 'Saturday long ride with the club, out to the coast and back over the hills'

/** A ride today with a long name, one a week ago, and a workout planned for `plannedOn`, straight into the throwaway profile. */
async function seed(page: Page, plannedOn: string) {
  await page.evaluate(
    async ({ long, plannedOn }) => {
      const now = new Date()
      const at = (daysAgo: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 7).getTime()
      const mk = (id: string, name: string, startedAt: number) => ({
        id, name, kind: 'free', simulated: false, startedAt, endedAt: startedAt + 5_400_000, movingS: 5400, elapsedS: 5500, distanceM: 48_000, kj: 900,
        tss: 85, intensityFactor: 0.75, np: 200, avgPower: 190, mmp: [], laps: [], powerZonesS: [], hrZonesS: [], athlete: { ftpW: 250, weightKg: 75 }, createdAt: Date.now(), updatedAt: Date.now(),
      })
      const plan = { id: 'week-plan', date: plannedOn, workoutId: 'builtin:sweet-spot-3x12', workout: null, name: 'Sweet spot 3×12', source: 'manual', createdAt: Date.now() }
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('freegaz')
        req.onsuccess = () => {
          const tx = req.result.transaction(['rides', 'schedule'], 'readwrite')
          tx.objectStore('rides').put(mk('week-today', long, at(0)))
          tx.objectStore('rides').put(mk('week-before', 'Tempo 2×20', at(7)))
          tx.objectStore('schedule').put(plan)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      })
    },
    { long: LONG, plannedOn },
  )
}

test('the Calendar has a week view: every card in full, a week at a time, workouts dragged between days, and it is remembered', async () => {
  const { page, userData } = ctx
  const now = new Date()
  const nextMonday = key(fromMonday(now, 7))
  const nextTuesday = key(fromMonday(now, 8))
  await seed(page, nextMonday)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Calendar', exact: true }).click()
  const cal = page.getByTestId('ride-calendar')
  await expect(cal).toHaveAttribute('data-view', 'month')

  // this week, Monday to Sunday, with the whole of a long name and the week's summary
  await cal.getByRole('radio', { name: 'Week' }).click()
  await expect(cal).toHaveAttribute('data-view', 'week')
  const days = cal.locator('[role="gridcell"][data-date]')
  await expect(days).toHaveCount(7)
  await expect(days.first()).toHaveAttribute('data-date', key(fromMonday(now, 0)))
  await expect(days.last()).toHaveAttribute('data-date', key(fromMonday(now, 6)))
  const today = cal.locator(`[data-date="${key(now)}"] [data-testid="calendar-ride"]`)
  await expect(today).toContainText(LONG)
  await expect(today.getByTestId('calendar-card-stats')).toContainText('1h 30m')
  await expect(cal.getByTestId('week-summary')).toContainText('Done')
  await expect(cal.getByTestId('calendar-summary')).toContainText('1 ride')
  await page.screenshot({ path: test.info().outputPath('calendar-week.png') })

  // a week back has last week's ride, and This week comes home
  await cal.getByRole('button', { name: 'Previous week' }).click()
  await expect(cal.getByTestId('calendar-ride')).toHaveCount(1)
  await expect(cal.getByTestId('calendar-ride')).toContainText('Tempo 2×20')
  await cal.getByRole('button', { name: 'This week' }).click()
  await expect(cal.locator('[data-today]')).toHaveCount(1)

  // next week: drag the planned workout from Monday to Tuesday
  await cal.getByRole('button', { name: 'Next week' }).click()
  const card = cal.locator(`[data-date="${nextMonday}"] [data-testid="calendar-planned"]`)
  await expect(card).toContainText('Sweet spot 3×12')
  // raw mouse input doesn't scroll, and a pointer near the edge makes the drag scroll the page; on a narrower
  // window the week is a row a day, so the card goes mid-screen and drops on the next row
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const from = await card.boundingBox()
  const to = await cal.locator(`[data-date="${nextTuesday}"]`).boundingBox()
  if (!from || !to) throw new Error('the week is not laid out')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await page.mouse.up()
  const moved = cal.locator(`[data-date="${nextTuesday}"] [data-testid="calendar-planned"]`)
  await expect(moved).toContainText('Sweet spot 3×12')
  await expect(card).toHaveCount(0)

  // a card opens its dialog, and a day's number opens the day, as in the month
  await moved.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await cal.locator(`[data-date="${nextTuesday}"] [data-testid="calendar-day-menu"]`).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // the choice is kept for this Mac: in its settings file, and after a reload
  await expect.poll(() => (JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')) as { calendar?: unknown }).calendar).toEqual({ view: 'week' })
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Calendar', exact: true }).click()
  await expect(page.getByTestId('ride-calendar')).toHaveAttribute('data-view', 'week')
  await page.getByTestId('ride-calendar').getByRole('radio', { name: 'Month' }).click()
  await expect(page.getByTestId('ride-calendar')).toHaveAttribute('data-view', 'month')
})
