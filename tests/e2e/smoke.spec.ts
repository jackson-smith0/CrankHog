import { expect, test } from '@playwright/test'
import { launchApp, type Launched } from './launch'

let ctx: Launched

test.beforeAll(async () => {
  ctx = await launchApp()
})

test.afterAll(async () => {
  await ctx?.close()
})

test('window boots with the app shell', async () => {
  await expect(ctx.page).toHaveTitle('CrankHog')
  await expect(ctx.page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(ctx.page.getByTestId('app-info')).toContainText('CrankHog')
})

test('a brand new install starts out imperial, through the real startup path', async () => {
  // Every other spec pins metric, so without this nothing end-to-end covers
  // the 0.6.0 default. The schema's own default is unit-tested; what this adds
  // is that a real launch with an empty profile actually arrives at it.
  const fresh = await launchApp({ units: null })
  try {
    const s = await fresh.page.evaluate(() => window.crankhog.invoke('settings.get', {}))
    expect(s.units).toBe('imperial')
    expect(s.speedUnit).toBe('mph')
    expect(s.weightUnit).toBe('lb')
  } finally {
    await fresh.close()
  }
})

test('IPC ping round-trips through the typed bridge', async () => {
  const res = await ctx.page.evaluate(() => window.crankhog.invoke('app.ping', { msg: 'pedal harder' }))
  expect(res.pong).toBe('pedal harder')
  expect(res.version).toMatch(/^\d+\.\d+\.\d+/)
})

test('test runs export into the throwaway profile, never the real Documents', async () => {
  const info = await ctx.page.evaluate(() => window.crankhog.invoke('app.info', {}))
  const { dir } = await ctx.page.evaluate(() => window.crankhog.invoke('files.exportDir', {}))
  expect(info.documents.startsWith(ctx.userData)).toBe(true)
  expect(dir.startsWith(ctx.userData)).toBe(true)
})

test('main rejects invalid IPC payloads', async () => {
  const err = await ctx.page.evaluate(async () => {
    try {
      // @ts-expect-error deliberately wrong payload shape
      await window.crankhog.invoke('app.ping', { msg: 42 })
      return null
    } catch (e) {
      return String(e)
    }
  })
  expect(err).toContain('Invalid request')
})

test('renderer is sandboxed and isolated', async () => {
  const prefs = await ctx.app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents
    // Runtime API (present in Electron 44) that is missing from its typings.
    const p = (wc as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences()
    return { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration }
  })
  expect(prefs).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false })

  const leaks = await ctx.page.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
  }))
  expect(leaks).toEqual({ require: 'undefined', process: 'undefined' })
})

test('page is served from the app:// origin with a CSP', async () => {
  expect(ctx.page.url()).toMatch(/^app:\/\/freegaz\//)

  const csp = await ctx.page.evaluate(() =>
    fetch(location.href).then((r) => r.headers.get('content-security-policy')),
  )
  expect(csp).toContain("script-src 'self'")
  expect(csp).toContain("object-src 'none'")

  // An injected inline script must not execute (script-src has no 'unsafe-inline').
  const inlineRan = await ctx.page.evaluate(async () => {
    const w = window as unknown as { __inlineRan?: boolean }
    const violation = new Promise<boolean>((resolve) => {
      document.addEventListener('securitypolicyviolation', () => resolve(true), { once: true })
      setTimeout(() => resolve(false), 1000)
    })
    const s = document.createElement('script')
    s.textContent = 'window.__inlineRan = true'
    document.head.appendChild(s)
    const violated = await violation
    return { ran: w.__inlineRan === true, violated }
  })
  expect(inlineRan).toEqual({ ran: false, violated: true })
})

test('Report a bug opens a pre-filled GitHub issue, with diagnostics the reporter can see', async () => {
  const { page, app } = ctx
  // catch the browser hand-off instead of opening one
  await app.evaluate(({ shell }) => {
    const g = globalThis as { __opened?: string[] }
    g.__opened = []
    shell.openExternal = async (url: string) => {
      g.__opened!.push(url)
    }
  })
  await page.getByTestId('report-bug').click()
  await expect(page.getByTestId('bug-diagnostics')).toContainText('CrankHog')
  await page.getByTestId('bug-title').fill('Theme flips after a units change')
  await page.getByTestId('bug-what').fill('Light mode turned dark.')
  await page.getByTestId('bug-send').click()
  await expect(page.getByRole('status').filter({ hasText: 'Opened on GitHub' })).toBeVisible()
  const opened = await app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? [])
  expect(opened).toHaveLength(1)
  const url = new URL(opened[0]!)
  expect(url.origin + url.pathname).toBe('https://github.com/raytfitzgerald/CrankHog/issues/new')
  expect(url.searchParams.get('title')).toBe('Theme flips after a units change')
  expect(url.searchParams.get('body')).toContain('Light mode turned dark.')
  expect(url.searchParams.get('body')).toContain('### Diagnostics')
  expect(url.searchParams.get('body')).not.toContain('/Users/')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('bug-report')).toHaveCount(0)
})

test('Home opens on the velodrome hero: before the first ride, Sir Loin laps it and the coach yells', async () => {
  const { page } = ctx
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  const hero = page.getByTestId('home-hero')
  await expect(hero.getByTestId('hero-title')).toHaveText("You're not on the track yet.")
  // no rides yet: the hog has the track to himself
  await expect(hero.getByTestId('velodrome-rider')).toHaveCount(0)
  await expect(hero.getByTestId('velodrome-hog')).toHaveCount(1)
  await expect(hero.getByTestId('velodrome-coach')).toBeVisible()
  await expect(hero.getByTestId('hero-coach')).toContainText('Drill Sergeant')
  await hero.getByTestId('hero-ride').click()
  await expect(page.getByTestId('ride-launcher')).toBeVisible()
})

test('cranking Sir Loin on Home brings out the two wolves, picture and all, from app://', async () => {
  const { page } = ctx
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  const hog = page.getByTestId('home-hero').getByTestId('velodrome-hog')
  // the first click lands on him; the rest anywhere on the track, as they would once he's a blur
  await hog.dispatchEvent('click')
  for (let i = 0; i < 12; i++) {
    await page.getByTestId('home-hero').getByRole('img', { name: /The velodrome/ }).dispatchEvent('click')
    await page.waitForTimeout(120)
  }
  const wolves = page.getByTestId('two-wolves')
  await expect(wolves).toBeVisible()
  // and carry on clicking, as anyone cranking him would: none of it skips the setup
  for (let i = 0; i < 8; i++) {
    await wolves.dispatchEvent('click')
    await page.waitForTimeout(120)
  }
  // the setup is the picture's own first caption, cut out of it: no words of ours on screen
  await expect(page.getByAltText('Inside you there are two wolves.')).toBeVisible()
  await expect(wolves).toHaveText('')
  const picture = page.getByTestId('two-wolves-picture')
  await expect(picture).toBeVisible({ timeout: 10_000 })
  // the lazy chunk and the picture both came through the app:// handler and the CSP
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(447)
  // the punchline slams down on its own, and the rest of the picture comes up behind it
  await expect(page.getByTestId('two-wolves-punchline')).toBeVisible()
  await expect(wolves).toHaveAttribute('data-whole', 'true', { timeout: 10_000 })
  // once it's all up, a click closes it
  await wolves.click()
  await expect(wolves).toHaveCount(0)
})
