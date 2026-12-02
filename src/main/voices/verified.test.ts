import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { evaluateCommonJs, readVerified } from './verified'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const good = 'exports.phonemize = async (text) => [text.toUpperCase()]\n'
// the same size, other code: what a swapped file would look like to a size check
const swapped = 'exports.phonemize = async (text) => [text.toLowerCase()]\n'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crankhog-verified-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('readVerified', () => {
  it('hands back a file that matches its checksum', async () => {
    await writeFile(join(dir, 'phonemizer.cjs'), good)
    expect((await readVerified(dir, { path: 'phonemizer.cjs', sha256: sha(good) })).toString('utf8')).toBe(good)
  })

  it('refuses a file of the right size with other contents', async () => {
    expect(swapped.length).toBe(good.length)
    await writeFile(join(dir, 'phonemizer.cjs'), swapped)
    await expect(readVerified(dir, { path: 'phonemizer.cjs', sha256: sha(good) })).rejects.toThrow("phonemizer.cjs doesn't match its checksum")
  })

  it('reads files in subfolders (the voice styles)', async () => {
    await writeFile(join(dir, 'af_heart.bin'), 'style')
    await expect(readVerified(dir, { path: 'af_heart.bin', sha256: sha('style') })).resolves.toHaveLength(5)
    await expect(readVerified(dir, { path: 'voices/missing.bin', sha256: sha('style') })).rejects.toThrow()
  })
})

describe('evaluateCommonJs', () => {
  it('runs the checked source, not whatever is at its path by then', async () => {
    const path = join(dir, 'phonemizer.cjs')
    await writeFile(path, good)
    const source = (await readVerified(dir, { path: 'phonemizer.cjs', sha256: sha(good) })).toString('utf8')
    await writeFile(path, swapped)
    const { phonemize } = evaluateCommonJs<{ phonemize: (t: string) => Promise<string[]> }>(source, path)
    expect(await phonemize('Go')).toEqual(['GO'])
  })

  it('gives the module what require would: module.exports, __filename and require', () => {
    const path = join(dir, 'mod.cjs')
    const m = evaluateCommonJs<{ file: string; join: unknown }>("module.exports = { file: __filename, join: require('node:path').join }", path)
    expect(m.file).toBe(path)
    expect(m.join).toBe(join)
  })
})
