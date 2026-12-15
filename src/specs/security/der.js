// A small DER (ASN.1) reader: enough to look inside PKCS#8 and SPKI keys.

/** The tag-length-value at `offset`: { tag, start, end, value }. Throws on malformed input. */
export function readTlv(bytes, offset = 0) {
  if (offset + 2 > bytes.length) throw new Error('The key data ends too early.')
  const tag = bytes[offset]
  let length = bytes[offset + 1]
  let header = 2
  if (length & 0x80) {
    const count = length & 0x7f
    if (count === 0 || count > 4) throw new Error('The key data has an unsupported length.')
    if (offset + 2 + count > bytes.length) throw new Error('The key data ends too early.')
    length = 0
    for (let i = 0; i < count; i++) length = length * 256 + bytes[offset + 2 + i]
    header += count
  }
  const start = offset + header
  const end = start + length
  if (end > bytes.length) throw new Error('The key data ends too early.')
  return { tag, start, end, value: bytes.subarray(start, end) }
}

/** The TLVs inside a constructed value (a SEQUENCE's contents). */
export function readChildren(value) {
  const out = []
  for (let offset = 0; offset < value.length;) {
    const item = readTlv(value, offset)
    out.push(item)
    offset = item.end
  }
  return out
}

/** Dotted text of an OBJECT IDENTIFIER's contents ("1.2.840.113549.1.1.1"). */
export function oidText(value) {
  const parts = [Math.floor(value[0] / 40), value[0] % 40]
  let n = 0
  for (let i = 1; i < value.length; i++) {
    n = n * 128 + (value[i] & 0x7f)
    if (!(value[i] & 0x80)) { parts.push(n); n = 0 }
  }
  return parts.join('.')
}
