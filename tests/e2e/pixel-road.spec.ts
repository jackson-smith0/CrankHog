import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

// The Pixel Road: the ride panel's 2D view, drawn every frame into a canvas,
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

test('a free ride opens on the Pixel Road: the world scrolls, the boxes float, the coach talks in a bubble, and Reduce Motion holds it still', async () => {
  const { page } = ctx
  await openFreeRide(page)
  // Journeys off would still drop the ride somewhere for the view, and show the map: this one stays on the Pixel Road
  await page.getByTestId('where-to-select').selectOption('none')
  await page.getByTestId('start-ride').click()

  // with no map, the Pixel Road is the only view: no tabs, and no old flat ride-along anywhere
  const road = page.getByTestId('pixel-road-panel')
  await expect(road).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Ride view' })).toHaveCount(0)
  await expect(page.getByTestId('ride-along')).toHaveCount(0)
  const canvas = page.getByTestId('pixel-road')
  await expect(canvas).toBeVisible()
  await expect(page.getByTestId('pixel-hud')).toBeVisible()
  await expect(page.getByTestId('pixel-hud-grade')).toBeVisible()
  await expect(page.getByTestId('pixel-place')).toContainText(/Meadow|Mountains|Canyon|Coast|City/)
  // the simulated trainer is pedalling, so the watts box is in a zone and says which
  await expect(page.getByTestId('pixel-hud-power3s')).toHaveAttribute('data-zone', /^Z[1-7]$/, { timeout: 15_000 })

  // the coach's ride-start line comes in a speech bubble over their sprite, not in the cue banner
  const bubble = page.getByTestId('pixel-bubble')
  await expect(bubble).not.toHaveText(/^\s*$/, { timeout: 15_000 })
  await expect(page.getByTestId('cue')).toHaveCount(0)
  // placed on the road by the next frame: inside the panel, and below the metric boxes
  const panel = await canvas.boundingBox()
  const hud = await page.getByTestId('pixel-hud').boundingBox()
  expect(panel && hud).toBeTruthy()
  await expect.poll(async () => (await bubble.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(panel!.x)
  const box = await bubble.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(panel!.x + panel!.width)
  expect(box!.y).toBeGreaterThanOrEqual(hud!.y + hud!.height)

  // it moves
  const a = await canvasHash(page)
  await expect.poll(() => canvasHash(page), { timeout: 5000 }).not.toBe(a)

  // Reduce Motion: a still that changes at most once a second
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(1200)
  const still = await canvasHash(page)
  await page.waitForTimeout(400)
  expect(await canvasHash(page)).toBe(still)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // the mute button, and folded, only the header stays
  await road.getByTestId('pixel-road-mute').click()
  await expect(road.getByTestId('pixel-road-mute')).toHaveAttribute('aria-pressed', 'true')
  await road.getByTestId('pixel-road-mute').click()
  await road.getByTestId('pixel-road-toggle').click()
  await expect(road).toHaveAttribute('data-mode', 'minimized')
  await expect(page.getByTestId('pixel-road')).toHaveCount(0)
  await road.getByTestId('pixel-road-toggle').click()

  await page.getByTestId('finish-ride').click()
  await page.getByRole('button', { name: 'Discard' }).click()
})
