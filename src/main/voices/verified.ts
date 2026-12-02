// Reading the downloaded voice files in the voice process. They sit in
// userData, where any program running as the rider could swap one for a file of
// the same size, and launch only checks sizes. So each is checked against its
// SHA-256 as it is read, and the phonemizer (code) is run from the very bytes
// that were checked, never read again from its path.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { compileFunction } from 'node:vm'

/** Reads `file` from `dir`; throws, handing out nothing, when it doesn't match its SHA-256. */
export async function readVerified(dir: string, file: { path: string; sha256: string }): Promise<Buffer> {
  const bytes = await readFile(join(dir, file.path))
  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error(`${file.path} doesn't match its checksum. Remove the natural voices and download them again.`)
  }
  return bytes
}

/** Runs CommonJS source as a module (as require would) and returns its exports. `filename` only names it, in stack traces. */
export function evaluateCommonJs<T>(source: string, filename: string): T {
  const module = { exports: {} as unknown }
  const run = compileFunction(source, ['exports', 'require', 'module', '__filename', '__dirname'], { filename })
  run.call(module.exports, module.exports, createRequire(filename), module, filename, dirname(filename))
  return module.exports as T
}
