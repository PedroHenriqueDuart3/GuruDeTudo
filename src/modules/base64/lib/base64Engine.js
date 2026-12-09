export const MAX_INPUT_CHARS = 96 * 1024 * 1024
export const MAX_DECODED_BYTES = 64 * 1024 * 1024
export const MAX_PREVIEW_CHARS = 2_000_000

const MIME_BY_EXTENSION = {
  txt: 'text/plain',
  json: 'application/json',
  xml: 'application/xml',
  csv: 'text/csv',
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
  avif: 'image/avif',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  gz: 'application/gzip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
}

const MAX_SIGNATURE_SCAN_BYTES = 8 * 1024 * 1024

function readAscii(bytes, start, length) {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

function containsAscii(bytes, value, limit = Math.min(bytes.length, MAX_SIGNATURE_SCAN_BYTES)) {
  if (!value || value.length > limit) return false
  for (let start = 0; start <= Math.min(bytes.length - value.length, limit - value.length); start++) {
    let matches = true
    for (let i = 0; i < value.length; i++) {
      if (bytes[start + i] !== value.charCodeAt(i)) {
        matches = false
        break
      }
    }
    if (matches) return true
  }
  return false
}

function sniffZip(bytes) {
  const hasOfficeManifest = containsAscii(bytes, '[Content_Types].xml')
  if (hasOfficeManifest && containsAscii(bytes, 'word/')) return { kind: 'binary', mime: MIME_BY_EXTENSION.docx, extension: 'docx', format: 'DOCX' }
  if (hasOfficeManifest && containsAscii(bytes, 'xl/')) return { kind: 'binary', mime: MIME_BY_EXTENSION.xlsx, extension: 'xlsx', format: 'XLSX' }
  if (hasOfficeManifest && containsAscii(bytes, 'ppt/')) return { kind: 'binary', mime: MIME_BY_EXTENSION.pptx, extension: 'pptx', format: 'PPTX' }
  return { kind: 'binary', mime: MIME_BY_EXTENSION.zip, extension: 'zip', format: 'ZIP' }
}

function parseDataUri(value) {
  if (!value.toLowerCase().startsWith('data:')) return { payload: value, declaredMime: '' }
  const comma = value.indexOf(',')
  if (comma < 0) throw new Error('Data URI inválida: separador ausente.')
  const header = value.slice(5, comma)
  const parts = header.split(';')
  const declaredMime = parts[0] && parts[0].includes('/') ? parts[0].toLowerCase() : ''
  if (!parts.slice(1).some((part) => part.toLowerCase() === 'base64')) throw new Error('A entrada precisa ser uma Data URI Base64.')
  return { payload: value.slice(comma + 1), declaredMime }
}

function normalizePayload(value) {
  if (typeof value !== 'string') throw new Error('A entrada precisa ser Base64 ou HEX.')
  const trimmed = value.trim()
  if (/^0x/i.test(trimmed)) {
    const compactHex = trimmed.slice(2).replace(/[\t\n\r ]/g, '')
    if (!compactHex) throw new Error('Informe um conteúdo HEX após o prefixo 0x.')
    if (!/^[A-Fa-f0-9]+$/.test(compactHex) || compactHex.length % 2 !== 0) throw new Error('HEX inválido: use pares hexadecimais após o prefixo 0x.')
    if (compactHex.length > MAX_INPUT_CHARS) throw new Error('Entrada HEX excede o limite seguro de 96 MB.')
    const decodedSize = compactHex.length / 2
    if (decodedSize > MAX_DECODED_BYTES) throw new Error('O conteúdo decodificado excede o limite seguro de 64 MB.')
    return { encoding: 'hex', compact: compactHex, declaredMime: '', decodedSize }
  }
  const { payload, declaredMime } = parseDataUri(trimmed)
  const compact = payload.replace(/[\t\n\r ]/g, '')
  if (!compact) throw new Error('Informe um conteúdo Base64.')
  if (compact.length > MAX_INPUT_CHARS) throw new Error('Entrada excede o limite seguro de 96 MB.')
  if (compact.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw new Error('Base64 inválido: use apenas caracteres Base64 e padding correto.')
  const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0
  const decodedSize = Math.floor((compact.length * 3) / 4) - padding
  if (decodedSize > MAX_DECODED_BYTES) throw new Error('O conteúdo decodificado excede o limite seguro de 64 MB.')
  return { encoding: 'base64', compact, declaredMime, decodedSize }
}

function sniff(bytes, declaredMime) {
  if (bytes.length >= 8 && readAscii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return { kind: 'image', mime: 'image/png', extension: 'png', format: 'PNG' }
  if (bytes.length >= 3 && readAscii(bytes, 0, 3) === '\xff\xd8\xff') return { kind: 'image', mime: 'image/jpeg', extension: 'jpg', format: 'JPEG' }
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(readAscii(bytes, 0, 6))) return { kind: 'image', mime: 'image/gif', extension: 'gif', format: 'GIF' }
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') return { kind: 'image', mime: 'image/webp', extension: 'webp', format: 'WEBP' }
  if (bytes.length >= 2 && readAscii(bytes, 0, 2) === 'BM') return { kind: 'image', mime: 'image/bmp', extension: 'bmp', format: 'BMP' }
  if (bytes.length >= 4 && (readAscii(bytes, 0, 4) === 'II*\0' || readAscii(bytes, 0, 4) === 'MM\0*')) return { kind: 'image', mime: 'image/tiff', extension: 'tiff', format: 'TIFF' }
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return { kind: 'image', mime: 'image/x-icon', extension: 'ico', format: 'ICO' }
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp' && ['avif', 'avis'].includes(readAscii(bytes, 8, 4))) return { kind: 'image', mime: 'image/avif', extension: 'avif', format: 'AVIF' }
  if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-') return { kind: 'binary', mime: 'application/pdf', extension: 'pdf', format: 'PDF' }
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06) || (bytes[2] === 0x07 && bytes[3] === 0x08))) return sniffZip(bytes)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return { kind: 'binary', mime: MIME_BY_EXTENSION.gz, extension: 'gz', format: 'GZIP' }
  if (bytes.length >= 7 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21 && bytes[4] === 0x1a && bytes[5] === 0x07) return { kind: 'binary', mime: MIME_BY_EXTENSION.rar, extension: 'rar', format: 'RAR' }
  if (bytes.length >= 6 && bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf && bytes[4] === 0x27 && bytes[5] === 0x1c) return { kind: 'binary', mime: MIME_BY_EXTENSION['7z'], extension: '7z', format: '7-Zip' }
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') return { kind: 'binary', mime: MIME_BY_EXTENSION.mp4, extension: 'mp4', format: 'MP4' }
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE') return { kind: 'binary', mime: MIME_BY_EXTENSION.wav, extension: 'wav', format: 'WAV' }
  if (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'ID3') return { kind: 'binary', mime: MIME_BY_EXTENSION.mp3, extension: 'mp3', format: 'MP3' }

  const declared = declaredMime.toLowerCase()
  const safeDeclared = declared && (declared.startsWith('text/') || declared === 'application/json' || declared.endsWith('+json') || declared === 'application/xml' || declared.endsWith('+xml'))
  let text = ''
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = ''
  }
  const hasBinaryControls = bytes.some((byte) => byte === 0 || (byte < 9) || (byte > 13 && byte < 32))
  if (text && (safeDeclared || !hasBinaryControls)) return { kind: 'text', mime: safeDeclared ? declared : guessTextMime(text), extension: extensionForMime(safeDeclared ? declared : guessTextMime(text)), format: 'texto', text }
  return { kind: 'binary', mime: declared && !declared.startsWith('image/') ? declared : 'application/octet-stream', extension: extensionForMime(declared) || 'bin', format: 'binário' }
}

function guessTextMime(text) {
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'application/json'
  if (trimmed.startsWith('<?xml') || trimmed.startsWith('<')) return 'application/xml'
  return 'text/plain'
}

function extensionForMime(mime) {
  const entry = Object.entries(MIME_BY_EXTENSION).find(([, value]) => value === mime)
  return entry?.[0] ?? ''
}

function imageDimensions(bytes, info) {
  if (info.format === 'PNG' && bytes.length >= 24) return { width: new DataView(bytes.buffer, bytes.byteOffset).getUint32(16), height: new DataView(bytes.buffer, bytes.byteOffset).getUint32(20) }
  if (info.format === 'JPEG') {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++
        continue
      }
      const marker = bytes[offset + 1]
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2
        continue
      }
      if (offset + 4 > bytes.length) break
      const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3]
      if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) break
      const isFrame = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)
      if (isFrame && segmentLength >= 7) return { width: (bytes[offset + 5] << 8) | bytes[offset + 6], height: (bytes[offset + 3] << 8) | bytes[offset + 4] }
      offset += 2 + segmentLength
    }
  }
  if ((info.format === 'GIF') && bytes.length >= 10) return { width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) }
  if (info.format === 'BMP' && bytes.length >= 26) return { width: Math.abs(new DataView(bytes.buffer, bytes.byteOffset).getInt32(18, true)), height: Math.abs(new DataView(bytes.buffer, bytes.byteOffset).getInt32(22, true)) }
  return null
}

export function decodeBase64(value) {
  const { encoding, compact, declaredMime, decodedSize } = normalizePayload(value)
  const bytes = new Uint8Array(decodedSize)
  if (encoding === 'hex') {
    for (let i = 0; i < decodedSize; i++) bytes[i] = Number.parseInt(compact.slice(i * 2, i * 2 + 2), 16)
  } else {
    const binary = atob(compact)
    if (binary.length !== decodedSize) throw new Error('Não foi possível validar o tamanho decodificado.')
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  }
  const info = sniff(bytes, declaredMime)
  const dimensions = info.kind === 'image' ? imageDimensions(bytes, info) : null
  return { bytes, byteLength: bytes.byteLength, ...info, dimensions, encoding }
}

export function safeFileName(name, extension = 'bin') {
  const base = String(name || 'conteudo').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'conteudo'
  return /\.[a-z0-9][a-z0-9_-]{0,19}$/i.test(base) ? base : `${base}.${extension}`
}

export function mimeLabel(mime) {
  return mime === 'application/octet-stream' ? 'application/octet-stream' : mime || 'desconhecido'
}
