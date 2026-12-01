// Byte work with the web platform only. The host runs this code in its guest sandbox, which has no Node modules or
// Buffer: Uint8Array, TextEncoder/TextDecoder, crypto.subtle, Blob and DecompressionStream are what it offers.

const utf8Decoder = new TextDecoder()
const utf8Encoder = new TextEncoder()
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const VALUE = new Int16Array(128).fill(-1)
for (let i = 0; i < ALPHABET.length; i++) VALUE[ALPHABET.charCodeAt(i)] = i

export const viewOf = input =>
  input instanceof Uint8Array ? input : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input)
export const u16 = (bytes, at) => bytes[at] | (bytes[at + 1] << 8)
export const u32 = (bytes, at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000
export const utf8 = bytes => utf8Decoder.decode(bytes)
export const utf8Bytes = text => utf8Encoder.encode(text)
export const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to))
export const sameBytes = (left, right) => left.length === right.length && left.every((byte, i) => byte === right[i])

/** Standard base64 with padding, as Buffer writes it. */
export function toBase64(bytes) {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63] + ALPHABET[(v >> 6) & 63] + ALPHABET[v & 63]
  }
  if (i + 1 === bytes.length) {
    const v = bytes[i] << 16
    out += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63] + '=='
  } else if (i + 2 === bytes.length) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8)
    out += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63] + ALPHABET[(v >> 6) & 63] + '='
  }
  return out
}

/** Decodes standard base64; undefined when the text is not base64 of whole bytes. */
export function fromBase64(text) {
  if (typeof text !== 'string' || text.length % 4 !== 0) return undefined
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const out = new Uint8Array((text.length / 4) * 3 - pad)
  let o = 0
  for (let i = 0; i < text.length; i += 4) {
    const quad = [0, 1, 2, 3].map(k => {
      const code = text.charCodeAt(i + k)
      if (code === 61 && i + k >= text.length - pad) return 0
      return code < 128 ? VALUE[code] : -1
    })
    if (quad.some(value => value < 0)) return undefined
    const v = (quad[0] << 18) | (quad[1] << 12) | (quad[2] << 6) | quad[3]
    if (o < out.length) out[o++] = v >> 16
    if (o < out.length) out[o++] = (v >> 8) & 255
    if (o < out.length) out[o++] = v & 255
  }
  return out
}

export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Inflates raw DEFLATE data; throws when the output would pass `limit` bytes. */
export async function inflateRaw(data, limit) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw new RangeError('the inflated data passes its limit')
    }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
