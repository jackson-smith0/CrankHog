// Content hashes for cloud sync. A row's hash is compared with the hash it had
// when it last synced, so equal content must give equal text: object keys are
// sorted at every level. Not a security hash; it only spots changes.

/** JSON text with object keys sorted at every level. Values are JSON-safe already (typed arrays encoded first); undefined object fields are left out, like JSON.stringify. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value)
    return text === undefined ? 'null' : text
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined || typeof v === 'function' ? 'null' : stableStringify(v))).join(',')}]`
  const obj = value as Record<string, unknown>
  const parts: string[] = []
  for (const k of Object.keys(obj).sort()) {
    const v = obj[k]
    if (v === undefined || typeof v === 'function') continue
    parts.push(`${JSON.stringify(k)}:${stableStringify(v)}`)
  }
  return `{${parts.join(',')}}`
}

function fnv1a(s: string, offset: number): number {
  let h = offset
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

const hex8 = (n: number) => n.toString(16).padStart(8, '0')

/** 64 bits as 16 hex digits: FNV-1a twice, with the standard offset and another, plus the length. */
export function contentHash(text: string): string {
  const a = fnv1a(text, 0x811c9dc5)
  const b = fnv1a(text, 0x050c5d1f) ^ Math.imul(text.length, 0x9e3779b1)
  return hex8(a) + hex8(b >>> 0)
}

/** The hash of a JSON-safe value. */
export const hashValue = (value: unknown): string => contentHash(stableStringify(value))
