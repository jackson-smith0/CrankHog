// Messages between main and the natural voices' own process (kokoro-worker.ts).

export interface WorkerPaths {
  /** Where `onnxruntime-node` resolves from: the project in development, Resources/kokoro-runtime when packaged. */
  runtimeDir: string
  /** The downloaded files (see kokoro-files.ts). */
  voicesDir: string
}

export type ToWorker =
  | ({ type: 'init'; threads: number } & WorkerPaths)
  | { type: 'say'; id: number; text: string; voice: string; speed: number }
  /** Forget every line still waiting. */
  | { type: 'hush' }
  /** Load the engine only, no model: does it work in this build? */
  | { type: 'probe'; runtimeDir: string }

export type FromWorker =
  | { type: 'ready' }
  /** The engine has begun making this chunk (main times each chunk from here). */
  | { type: 'started'; id: number }
  | { type: 'audio'; id: number; pcm: Float32Array; sampleRate: number }
  | { type: 'probe'; runtime: string }
  /** `id` null: the engine itself failed to load. */
  | { type: 'error'; id: number | null; message: string }
