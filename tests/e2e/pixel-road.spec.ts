import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

// The Pixel Road: the ride panel's 16-bit tab, drawn every frame into a canvas,
// with the metrics floating in boxes over the sky.
let ctx: Launched

test.beforeAll(async () => {
  ctx = await launchApp({ sim: true })
})
test.afterAll(async () => {
  await ctx?.close()
})

/** A cheap fingerprint of what the canvas shows right now. */
const canvasHash = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="pixel-road"]')
    const d = c?.getContext('2d')?.getImageData(0, 0, c.width, c.height).data
    if (!d) return 0
    let h = 0
    for (let i = 0; i < d.length; i += 97) h = (h * 31 + (d[i] ?? 0)) | 0
    return h
  })

test('a free ride on the Pixel Road: the world scrolls, the boxes float, and Reduce Motion holds it still', async () => {
  const { page } = ctx
  await openFreeRide(page)
  const views = page.getByRole('radiogroup', { name: 'Ride view' })
  await expect(views.getByRole('radio')).toHaveText(['2D ride-along', 'Pixel road'])
  await views.getByRole('radio', { name: 'Pixel road' }).click()
  await page.getByTestId('start-ride').click()

  const canvas = page.getByTestId('pixel-road')
  await expect(canvas).toBeVisible()
  await expect(page.getByTestId('pixel-hud')).toBeVisible()
  await expect(page.getByTestId('pixel-hud-grade')).toBeVisible()
  await expect(page.getByTestId('pixel-place')).toContainText(/Meadow|Mountains|Canyon|Coast|City/)
  // the simulated trainer is pedalling, so the watts box is in a zone and says which
  await expect(page.getByTestId('pixel-hud-power3s')).toHaveAttribute('data-zone', /^Z[1-7]$/, { timeout: 15_000 })

  // it moves
  const a = await canvasHash(page)
  await expect.poll(() => canvasHash(page), { timeout: 5000 }).not.toBe(a)

  // the choice is kept: back on the ride-along and over again
  await views.getByRole('radio', { name: '2D ride-along' }).click()
  await expect(page.getByTestId('ride-along')).toBeVisible()
  await expect(canvas).toHaveCount(0)
  await views.getByRole('radio', { name: 'Pixel road' }).click()
  await expect(page.getByTestId('pixel-road')).toBeVisible()

  // Reduce Motion: a still that changes at most once a second
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(1200)
  const still = await canvasHash(page)
  await page.waitForTimeout(400)
  expect(await canvasHash(page)).toBe(still)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // folded, only the header stays
  await page.getByTestId('pixel-road-toggle').click()
  await expect(page.getByTestId('pixel-road-panel')).toHaveAttribute('data-mode', 'minimized')
  await expect(page.getByTestId('pixel-road')).toHaveCount(0)
  await page.getByTestId('pixel-road-toggle').click()

  await page.getByTestId('finish-ride').click()
  await page.getByRole('button', { name: 'Discard' }).click()
})
