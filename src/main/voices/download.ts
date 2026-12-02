// Downloads files to a folder, each checked against its SHA-256 before it is
// put in place. A file cut off half way is picked up where it stopped next
// time; one that is already there is skipped.
import { createHash, type Hash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat, truncate } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export interface DownloadFile {
  path: string
  url: string
  sha256: string
  size: number
}

/** The slice of fetch this needs (a fake in tests). */
export type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; body: ReadableStream<Uint8Array> | null }>

export interface DownloadOpts {
  fetch: Fetch
  signal?: AbortSignal
  /** Bytes in place so far, across all files. */
  onBytes?: (received: number) => void
}

async function sizeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).size
  } catch {
    return null
  }
}

/**
 * Whether every file is in place, by size alone: cheap enough for each launch.
 * The size doesn't prove the content (anything can write to userData), so the
 * voice process checks each file's SHA-256 when it reads it (readVerified).
 */
export async function hasAll(files: readonly DownloadFile[], dir: string): Promise<boolean> {
  for (const f of files) if ((await sizeOf(join(dir, f.path))) !== f.size) return false
  return true
}

/** Bytes already here: whole files, and what a stopped download left in `.part` files for the next one to pick up. */
export async function bytesOnDisk(files: readonly DownloadFile[], dir: string): Promise<number> {
  let n = 0
  for (const f of files) {
    const dest = join(dir, f.path)
    n += (await sizeOf(dest)) === f.size ? f.size : Math.min(f.size, (await sizeOf(`${dest}.part`)) ?? 0)
  }
  return n
}

export async function downloadAll(files: readonly DownloadFile[], dir: string, opts: DownloadOpts): Promise<void> {
  let done = 0
  for (const f of files) {
    const dest = join(dir, f.path)
    if ((await sizeOf(dest)) !== f.size) await downloadOne(f, dest, opts, (n) => opts.onBytes?.(done + n))
    done += f.size
    opts.onBytes?.(done)
  }
}

async function hashOf(path: string, hash: Hash): Promise<void> {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
}

async function downloadOne(f: DownloadFile, dest: string, opts: DownloadOpts, progress: (n: number) => void): Promise<void> {
  const part = `${dest}.part`
  await mkdir(dirname(dest), { recursive: true })
  let have = (await sizeOf(part)) ?? 0
  if (have >= f.size) {
    await rm(part, { force: true })
    have = 0
  }
  let hash = createHash('sha256')
  if (have > 0) await hashOf(part, hash)

  const res = await opts.fetch(f.url, { headers: have > 0 ? { Range: `bytes=${have}-` } : {}, signal: opts.signal })
  if (have > 0 && res.status === 200) {
    // the server sent the whole file again: start this one over
    await truncate(part, 0)
    hash = createHash('sha256')
    have = 0
  }
  if (!res.ok || !res.body) throw new Error(`${f.path}: the server answered ${res.status}`)

  const fh = await open(part, have > 0 ? 'a' : 'w')
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      have += chunk.length
      if (have > f.size) throw new Error(`${f.path} is bigger than expected`)
      hash.update(chunk)
      await fh.write(chunk)
      progress(have)
    }
  } finally {
    await fh.close()
  }
  if (have !== f.size) throw new Error(`${f.path}: the download stopped at ${have} of ${f.size} bytes`)
  if (hash.digest('hex') !== f.sha256) {
    await rm(part, { force: true })
    throw new Error(`${f.path} didn't match its checksum`)
  }
  await rename(part, dest)
}
