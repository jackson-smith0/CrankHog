import { app, type BrowserWindow } from 'electron'

/**
 * CRANKHOG_SELFTEST=1: boot, round-trip one IPC call through the real preload,
 * print the result and exit. Used to smoke-test the *packaged* app, which
 * Playwright cannot drive (the hardening fuses disable --inspect).
 */
export function runSelfTestIfRequested(win: BrowserWindow): void {
  if (process.env.CRANKHOG_SELFTEST !== '1') return

  const fail = (why: string) => {
    process.stdout.write(`SELFTEST FAIL ${why}\n`)
    app.exit(1)
  }
  const timer = setTimeout(() => fail('timeout'), 20_000)

  win.webContents.once('did-finish-load', () => {
    win.webContents
      .executeJavaScript(
        // the updater's status shows whether this build can update itself (packaged, Developer ID signed);
        // voices.check loads ONNX Runtime from Resources/kokoro-runtime in the natural voices' own process
        "Promise.all([window.crankhog.invoke('app.ping', { msg: 'selftest' }), window.crankhog.invoke('update.status', {}), window.crankhog.invoke('voices.check', {})]).then(([r, update, voices]) => JSON.stringify({ r, update, voices, url: location.href }))",
      )
      .then((json: string) => {
        clearTimeout(timer)
        const { voices } = JSON.parse(json) as { voices: { ok: boolean; error: string | null } }
        if (!voices.ok) return fail(`the natural voices' engine didn't load: ${voices.error}`)
        process.stdout.write(`SELFTEST OK ${json}\n`)
        app.exit(0)
      })
      .catch((e: unknown) => fail(String(e)))
  })
}
