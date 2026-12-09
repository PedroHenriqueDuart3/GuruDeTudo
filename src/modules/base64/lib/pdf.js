const MAX_PDF_CHARS = 8_000_000
const PAGE_WIDTH = 595
const PAGE_HEIGHT = 842
const MARGIN = 42
const LINE_HEIGHT = 13
const MAX_CHARS_PER_LINE = 108
const LINES_PER_PAGE = Math.floor((PAGE_HEIGHT - MARGIN * 2 - 28) / LINE_HEIGHT)

function pdfText(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
}

function wrapLines(text) {
  const result = []
  for (const sourceLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!sourceLine) {
      result.push('')
      continue
    }
    for (let i = 0; i < sourceLine.length; i += MAX_CHARS_PER_LINE) result.push(sourceLine.slice(i, i + MAX_CHARS_PER_LINE))
  }
  return result
}

export function createTextPdf(text, title = 'conteudo') {
  if (typeof text !== 'string' || text.length > MAX_PDF_CHARS) throw new Error('O texto excede o limite seguro para geração de PDF.')
  const lines = wrapLines(text)
  const pages = []
  for (let offset = 0; offset < Math.max(lines.length, 1); offset += LINES_PER_PAGE) pages.push(lines.slice(offset, offset + LINES_PER_PAGE))
  const objects = []
  const add = (content) => {
    objects.push(content)
    return objects.length
  }
  const catalog = add('')
  const pagesObject = add('')
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>')
  const pageRefs = []
  for (const pageLines of pages) {
    const contentLines = [`BT`, `/F1 9 Tf`, `${MARGIN} ${PAGE_HEIGHT - MARGIN} Td`, `${LINE_HEIGHT} TL`, `(${pdfText(title).slice(0, 100)}) Tj`, `0 -${LINE_HEIGHT} Td`]
    for (const line of pageLines) contentLines.push(`(${pdfText(line)}) Tj`, `0 -${LINE_HEIGHT} Td`)
    contentLines.push('ET')
    const stream = contentLines.join('\n')
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    const page = add(`<< /Type /Page /Parent ${pagesObject} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`)
    pageRefs.push(page)
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObject} 0 R >>`
  objects[pagesObject - 1] = `<< /Type /Pages /Kids [${pageRefs.map((ref) => `${ref} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`

  let output = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets[index + 1] = output.length
    output += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = output.length
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) output += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([latin1Bytes(output)], { type: 'application/pdf' })
}

function latin1Bytes(value) {
  const bytes = new Uint8Array(value.length)
  for (let i = 0; i < value.length; i++) bytes[i] = value.charCodeAt(i) & 0xff
  return bytes
}
