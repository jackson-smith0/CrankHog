// The natural voices' own process (an Electron utilityProcess): Kokoro-82M on
// ONNX Runtime, on the CPU. It lives apart from main and the page so making a
// line never stalls Bluetooth, the ride tick or the 3D map, and a crash here
// costs one line (main falls back to a Mac voice and starts it again).
//
// It loads two things that aren't in the app bundle's JavaScript: ONNX Runtime
// (a native module shipped in Resources/kokoro-runtime) and eSpeak NG's
// phonemizer (downloaded with the voices; see kokoro-files.ts for why). Every
// downloaded file is checked against its SHA-256 as it is read, and the
// phonemizer and the model are used from the bytes that were checked.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type * as OrtTypes from 'onnxruntime-node'
import { KOKORO_SAMPLE_RATE, KOKORO_STYLE_DIM, phonemesFor, styleOffset, tokenize, type Phonemize } from '@core/voice/kokoro-text'
import { KOKORO_FILES, MODEL_FILE, PHONEMIZER_FILE, type KokoroFile } from './kokoro-files'
import type { FromWorker, ToWorker } from './protocol'
import { evaluateCommonJs, readVerified } from './verified'

type Ort = typeof OrtTypes

interface ParentPort {
  on(event: 'message', listener: (e: { data: ToWorker }) => void): void
  postMessage(message: FromWorker): void
}
const port = (process as unknown as { parentPort: ParentPort }).parentPort

function loadOrt(runtimeDir: string): Ort {
  return createRequire(join(runtimeDir, 'kokoro-runtime.js'))('onnxruntime-node') as Ort
}

interface Engine {
  ort: Ort
  session: OrtTypes.InferenceSession
  phonemize: Phonemize
  voicesDir: string
}

let engine: Promise<Engine> | null = null
const styles = new Map<string, Float32Array>()
let queue: Extract<ToWorker, { type: 'say' }>[] = []
let busy = false

function fileFor(path: string): KokoroFile {
  const f = KOKORO_FILES.find((x) => x.path === path)
  if (!f) throw new Error(`${path} isn't one of the natural voices' files`)
  return f
}

async function load(msg: Extract<ToWorker, { type: 'init' }>): Promise<Engine> {
  const ort = loadOrt(msg.runtimeDir)
  // the phonemizer first: it's small, and it's code
  const phonemizer = await readVerified(msg.voicesDir, fileFor(PHONEMIZER_FILE))
  const { phonemize } = evaluateCommonJs<{ phonemize: Phonemize }>(phonemizer.toString('utf8'), join(msg.voicesDir, PHONEMIZER_FILE))
  // about 0.1 s to read and hash on an M4; the session is made from these bytes, not the file again
  const model = await readVerified(msg.voicesDir, fileFor(MODEL_FILE))
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    // enough to beat real time with room to spare; the rest of the Mac is busy with the ride
    intraOpNumThreads: msg.threads,
    interOpNumThreads: 1,
  })
  const e: Engine = { ort, session, phonemize, voicesDir: msg.voicesDir }
  // the first run sets up the graph; do it now rather than on the first real line
  await synth(e, 'Ready.', 'af_heart', 1)
  return e
}

async function styleFor(e: Engine, voice: string): Promise<Float32Array> {
  const cached = styles.get(voice)
  if (cached) return cached
  const bytes = await readVerified(e.voicesDir, fileFor(`voices/${voice}.bin`))
  const style = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  styles.set(voice, style)
  return style
}

async function synth(e: Engine, text: string, voice: string, speed: number): Promise<Float32Array> {
  const ids = tokenize(await phonemesFor(text, voice.startsWith('a'), e.phonemize))
  const style = await styleFor(e, voice)
  const at = styleOffset(ids.length)
  const out = await e.session.run({
    input_ids: new e.ort.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, ids.length]),
    style: new e.ort.Tensor('float32', style.slice(at, at + KOKORO_STYLE_DIM), [1, KOKORO_STYLE_DIM]),
    speed: new e.ort.Tensor('float32', Float32Array.of(speed), [1]),
  })
  return (out['waveform']!.data as Float32Array).slice()
}

async function pump(): Promise<void> {
  if (busy || !engine) return
  busy = true
  try {
    const e = await engine
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        port.postMessage({ type: 'started', id: job.id })
        const pcm = await synth(e, job.text, job.voice, job.speed)
        port.postMessage({ type: 'audio', id: job.id, pcm, sampleRate: KOKORO_SAMPLE_RATE })
      } catch (err) {
        port.postMessage({ type: 'error', id: job.id, message: String(err) })
      }
    }
  } catch {
    // the engine failed to load; that was reported when it did
  } finally {
    busy = false
  }
}

port.on('message', ({ data: msg }) => {
  switch (msg.type) {
    case 'init':
      if (engine) return
      engine = load(msg)
      engine.then(
        () => {
          port.postMessage({ type: 'ready' })
          void pump()
        },
        (err: unknown) => port.postMessage({ type: 'error', id: null, message: String(err) }),
      )
      return
    case 'say':
      queue.push(msg)
      void pump()
      return
    case 'hush':
      queue = []
      return
    case 'probe':
      try {
        const ort = loadOrt(msg.runtimeDir)
        port.postMessage({ type: 'probe', runtime: ort.env.versions.common ?? 'unknown' })
      } catch (err) {
        port.postMessage({ type: 'error', id: null, message: String(err) })
      }
      return
  }
})
