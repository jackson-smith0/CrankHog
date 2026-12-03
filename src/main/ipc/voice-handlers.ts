import { app, utilityProcess } from 'electron'
import { join } from 'node:path'
import { KOKORO_FILES, KOKORO_FOLDER } from '../voices/kokoro-files'
import { NaturalVoices, type VoiceProcess } from '../voices/natural-voices'
import type { FromWorker } from '../voices/protocol'
import { handle } from './register'
import type { NaturalVoicesStatus } from '@shared/ipc/contract'

/** Where the voice process finds ONNX Runtime: the project in development, Resources/kokoro-runtime in the app. */
function runtimeDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'kokoro-runtime') : app.getAppPath()
}

function spawnVoiceProcess(): VoiceProcess {
  const child = utilityProcess.fork(join(__dirname, 'kokoro-worker.js'), [], { serviceName: 'CrankHog Voices', stdio: 'inherit' })
  return {
    post: (msg) => child.postMessage(msg),
    onMessage: (listener) => child.on('message', (m: FromWorker) => listener(m)),
    onExit: (listener) => child.once('exit', () => listener()),
    kill: () => void child.kill(),
  }
}

export function registerVoiceHandlers(opts: { userData: string; onStatus: (s: NaturalVoicesStatus) => void; hold: () => boolean }): NaturalVoices {
  const voices = new NaturalVoices({
    files: KOKORO_FILES,
    dir: join(opts.userData, 'voices', KOKORO_FOLDER),
    runtimeDir: runtimeDir(),
    fetch: (url, init) => fetch(url, init),
    spawn: spawnVoiceProcess,
    onStatus: opts.onStatus,
    hold: opts.hold,
  })
  const ready = voices.init().catch(() => voices.get())

  handle('voices.status', async () => {
    await ready
    return voices.get()
  })
  handle('voices.download', async () => {
    await ready
    return voices.startDownload()
  })
  handle('voices.stop', () => voices.stopDownload())
  handle('voices.remove', () => voices.remove())
  handle('voices.say', async ({ text, voice, speed }) => {
    await ready
    try {
      const { pcm, sampleRate } = await voices.say(text, voice, speed)
      return { ok: true, pcm, sampleRate }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  handle('voices.hush', () => {
    voices.hush()
    return { ok: true }
  })
  handle('voices.warm', async ({ retry }) => {
    await ready
    return { ok: voices.warm(retry ?? false) }
  })
  handle('voices.check', () => voices.check())
  app.on('will-quit', () => voices.dispose())
  return voices
}
