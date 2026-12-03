import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bytesOnDisk, downloadAll, hasAll, type DownloadFile, type Fetch } from './download'

const bytes = (n: number, seed = 1) => Buffer.from(Array.from({ length: n }, (_, i) => (i * seed + 7) % 251))
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const fileOf = (path: string, body: Buffer): DownloadFile => ({ path, url: `https://example.test/${path}`, sha256: sha(body), size: body.length })

/** Serves bodies by URL in small chunks; honours Range unless told not to. */
function server(bodies: Record<string, Buffer>, opts: { ignoreRange?: boolean } = {}) {
  const calls: { url: string; range: string | undefined }[] = []
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, range: init.headers['Range'] })
    const body = bodies[url]
    if (!body) return { ok: false, status: 404, body: null }
    const m = /^bytes=(\d+)-$/.exec(init.headers['Range'] ?? '')
    const from = m && !opts.ignoreRange ? Number(m[1]) : 0
    const rest = body.subarray(from)
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < rest.length; i += 1000) c.enqueue(new Uint8Array(rest.subarray(i, i + 1000)))
        c.close()
      },
    })
    return { ok: true, status: from > 0 ? 206 : 200, body: stream }
  }
  return { fetch, calls }
}

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crankhog-dl-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('downloadAll', () => {
  it('puts every file in place, checked, and reports the bytes', async () => {
    const a = bytes(5000)
    const b = bytes(2500, 3)
    const files = [fileOf('model.onnx', a), fileOf('voices/x.bin', b)]
    const { fetch } = server({ [files[0]!.url]: a, [files[1]!.url]: b })
    const seen: number[] = []
    await downloadAll(files, dir, { fetch, onBytes: (n) => seen.push(n) })
    expect(await readFile(join(dir, 'model.onnx'))).toEqual(a)
    expect(await readFile(join(dir, 'voices/x.bin'))).toEqual(b)
    expect(seen.at(-1)).toBe(7500)
    expect(await hasAll(files, dir)).toBe(true)
  })

  it('refuses a file that fails its checksum, and leaves nothing behind', async () => {
    const good = bytes(3000)
    const file = fileOf('model.onnx', good)
    const { fetch } = server({ [file.url]: bytes(3000, 5) })
    await expect(downloadAll([file], dir, { fetch })).rejects.toThrow(/checksum/)
    await expect(stat(join(dir, 'model.onnx'))).rejects.toThrow()
    await expect(stat(join(dir, 'model.onnx.part'))).rejects.toThrow()
    expect(await hasAll([file], dir)).toBe(false)
  })

  it('picks a cut-off file up where it stopped', async () => {
    const body = bytes(6000)
    const file = fileOf('model.onnx', body)
    await writeFile(join(dir, 'model.onnx.part'), body.subarray(0, 2500))
    const { fetch, calls } = server({ [file.url]: body })
    await downloadAll([file], dir, { fetch })
    expect(calls[0]!.range).toBe('bytes=2500-')
    expect(await readFile(join(dir, 'model.onnx'))).toEqual(body)
  })

  it('starts a file over when the server sends all of it again', async () => {
    const body = bytes(6000)
    const file = fileOf('model.onnx', body)
    await writeFile(join(dir, 'model.onnx.part'), body.subarray(0, 2500))
    const { fetch } = server({ [file.url]: body }, { ignoreRange: true })
    await downloadAll([file], dir, { fetch })
    expect(await readFile(join(dir, 'model.onnx'))).toEqual(body)
  })

  it('skips what is already there', async () => {
    const body = bytes(1000)
    const file = fileOf('voices/x.bin', body)
    await mkdir(join(dir, 'voices'))
    await writeFile(join(dir, 'voices/x.bin'), body)
    const { fetch, calls } = server({})
    await downloadAll([file], dir, { fetch })
    expect(calls).toEqual([])
  })

  it('counts what is here: whole files, and what stopped downloads left', async () => {
    const files = [fileOf('model.onnx', bytes(6000)), fileOf('voices/x.bin', bytes(1000)), fileOf('voices/y.bin', bytes(1000, 3))]
    expect(await bytesOnDisk(files, dir)).toBe(0)
    await mkdir(join(dir, 'voices'))
    await writeFile(join(dir, 'model.onnx.part'), bytes(2500))
    await writeFile(join(dir, 'voices/x.bin'), bytes(1000))
    expect(await bytesOnDisk(files, dir)).toBe(3500)
    expect(await hasAll(files, dir)).toBe(false)
  })

  it('says which file the server refused', async () => {
    const file = fileOf('model.onnx', bytes(10))
    const { fetch } = server({})
    await expect(downloadAll([file], dir, { fetch })).rejects.toThrow('model.onnx: the server answered 404')
  })
})
