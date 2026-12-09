import { decodeBase64 } from './lib/base64Engine'

const cancelled = new Set()

self.onmessage = (event) => {
  const { id, method, params } = event.data
  if (method === '__cancel') {
    cancelled.add(id)
    return
  }
  if (method !== 'decode') {
    self.postMessage({ id, error: { message: 'Operação desconhecida.' } })
    return
  }
  try {
    const result = decodeBase64(params.input)
    if (cancelled.has(id)) return
    self.postMessage({ id, result }, [result.bytes.buffer])
  } catch (error) {
    if (!cancelled.has(id)) self.postMessage({ id, error: { message: error?.message || 'Não foi possível processar o Base64.' } })
  } finally {
    cancelled.delete(id)
  }
}
