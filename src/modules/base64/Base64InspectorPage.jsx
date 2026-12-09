import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mdiCheckDecagramOutline, mdiClose, mdiCodeBraces, mdiContentCopy, mdiDownload, mdiFileDocumentOutline, mdiTrayArrowUp } from '@mdi/js'
import Button, { IconButton } from '@core/components/Button'
import Icon from '@core/components/Icon'
import { useToast } from '@core/components/Toast'
import { Alert, Card, DropZone, EmptyState, Tag, TextField, Toolbar, ToolbarDivider } from '@core/components/ui'
import { copyToClipboard, downloadBlob, formatBytes, pickFile, readFileAsText } from '@core/utils'
import PageHeader from '@layouts/components/PageHeader'
import { createTextPdf } from './lib/pdf'
import { MAX_INPUT_CHARS, MAX_PREVIEW_CHARS, safeFileName } from './lib/base64Engine'
import { createWorkerClient } from '@core/workers/createWorkerClient'
import '@/shared/workspace.css'
import './base64.css'

function useBase64Worker() {
  const client = useMemo(() => createWorkerClient(() => new Worker(new URL('./base64.worker.js', import.meta.url), { type: 'module' })), [])
  useEffect(() => () => client.terminate(), [client])
  return client
}

function MetaRow({ label, value }) {
  return (
    <div className="base64-meta__row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export default function Base64InspectorPage() {
  const client = useBase64Worker()
  const toast = useToast()
  const [source, setSource] = useState('')
  const [name, setName] = useState('conteudo')
  const [meta, setMeta] = useState(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const request = useRef(null)
  const bytesRef = useRef(null)
  const textRef = useRef('')
  const objectUrl = useRef('')

  const releasePreview = useCallback(() => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = ''
    bytesRef.current = null
    textRef.current = ''
  }, [])

  useEffect(() => () => releasePreview(), [releasePreview])

  const clear = useCallback(() => {
    request.current && client.cancel(request.current)
    request.current = null
    requestId.current += 1
    releasePreview()
    setSource('')
    setName('conteudo')
    setMeta(null)
    setPreview('')
    setError('')
    setBusy(false)
  }, [client, releasePreview])

  const inspect = useCallback(async (value = source) => {
    const input = value.trim()
    if (!input) return setError('Informe ou cole um conteúdo Base64 ou HEX.')
    if (input.length > MAX_INPUT_CHARS) return setError('A entrada excede o limite seguro de 96 MB.')
    request.current && client.cancel(request.current)
    releasePreview()
    const currentRequest = ++requestId.current
    setBusy(true)
    setError('')
    setMeta(null)
    setPreview('')
    try {
      const task = client.call('decode', { input })
      request.current = task.id
      const result = await task
      if (currentRequest !== requestId.current) return
      bytesRef.current = result.bytes
      textRef.current = result.text || ''
      const blob = new Blob([result.bytes], { type: result.mime })
      objectUrl.current = URL.createObjectURL(blob)
      setMeta({ ...result, bytes: undefined, text: undefined })
      if (result.kind === 'text') setPreview((result.text || '').slice(0, MAX_PREVIEW_CHARS))
    } catch (err) {
      if (!err.cancelled && !err.terminated && currentRequest === requestId.current) setError(err.message || 'Não foi possível processar a entrada.')
    } finally {
      if (currentRequest === requestId.current) {
        request.current = null
        setBusy(false)
      }
    }
  }, [client, releasePreview, source])

  const importFile = async (file, fileError) => {
    if (fileError) return setError(fileError.message)
    if (!file) return
    if (file.size > MAX_INPUT_CHARS) return setError('O arquivo Base64 excede o limite seguro de 96 MB.')
    setBusy(true)
    setError('')
    try {
      const content = await readFileAsText(file)
      setSource(content)
      setName(file.name.replace(/\.[^.]+$/, '') || 'conteudo')
      await inspect(content)
      toast.success('Conteúdo importado', { description: `${formatBytes(file.size)} · processado localmente` })
    } catch (err) {
      setBusy(false)
      setError(err.message || 'Não foi possível ler o arquivo.')
    }
  }

  const downloadOriginal = () => {
    if (!meta || !bytesRef.current) return
    const filename = meta.kind === 'text'
      ? safeFileName(name.replace(/\.[^.]+$/, ''), 'txt')
      : safeFileName(name, meta.extension)
    downloadBlob(new Blob([bytesRef.current], { type: meta.mime }), filename)
    toast.success('Download iniciado', { description: filename })
  }

  const downloadPdf = () => {
    if (!meta || meta.kind !== 'text' || !textRef.current) return
    try {
      const pdf = createTextPdf(textRef.current, name)
      const filename = safeFileName(name, 'pdf').replace(/\.[^.]+$/, '.pdf')
      downloadBlob(pdf, filename)
      toast.success('PDF gerado', { description: filename })
    } catch (err) {
      toast.error('Não foi possível gerar o PDF', { description: err.message })
    }
  }

  const copyPreview = async () => {
    if (!preview) return
    try {
      await copyToClipboard(preview)
      toast.success('Prévia copiada')
    } catch (err) {
      toast.error('Não foi possível copiar', { description: err.message })
    }
  }

  const handleSourceChange = (event) => {
    setSource(event.target.value)
    if (meta || error) {
      releasePreview()
      setMeta(null)
      setPreview('')
      setError('')
    }
  }

  const previewUrl = objectUrl.current
  const hasResult = !!meta && !!bytesRef.current
  const isText = meta?.kind === 'text'
  const isImage = meta?.kind === 'image'
  const previewTruncated = isText && textRef.current.length > preview.length

  return (
    <div className="tool-page base64-page">
      <PageHeader
        icon={mdiFileDocumentOutline}
        eyebrow="Módulo · Base64"
        title="Base64 Inspector"
        description="Cole uma string Base64, identifique seu conteúdo, visualize imagens sem recompactar e baixe o resultado. Tudo é processado localmente e apagado ao limpar ou sair da aba."
      />

      <Toolbar className="tool-toolbar">
        <Button variant="ghost" size="sm" icon={mdiTrayArrowUp} onClick={async () => importFile(await pickFile('.txt,.b64,.base64,.hex,text/plain'))}>
          Importar arquivo
        </Button>
        <Button size="sm" icon={mdiCheckDecagramOutline} onClick={() => inspect()} disabled={!source.trim() || busy} loading={busy}>
          Identificar
        </Button>
        <ToolbarDivider />
        <Button variant="outlined" size="sm" icon={mdiDownload} onClick={downloadOriginal} disabled={!hasResult}>
          Baixar original
        </Button>
        <Button variant="ghost" size="sm" icon={mdiFileDocumentOutline} onClick={downloadPdf} disabled={!isText || !textRef.current}>
          Baixar PDF
        </Button>
        <IconButton icon={mdiClose} label="Limpar conteúdo e memória temporária" onClick={clear} disabled={!source && !meta && !error} />
      </Toolbar>

      <Alert kind="info" title="Privacidade por padrão" className="base64-privacy">
        A entrada não vai para localStorage, histórico, URL, rede ou logs. Para exibir e baixar o resultado, o navegador precisa mantê-lo apenas temporariamente na memória desta aba; limpar libera as referências e revoga a prévia.
      </Alert>

      <div className="base64-workspace">
        <DropZone onFile={importFile} accept=".txt,.b64,.base64,.hex" label="Solte um arquivo Base64 ou HEX">
          <Card title="Entrada Base64 / HEX" subtitle="Aceita Base64, Data URI Base64 ou HEX SQL iniciado por 0x." className="base64-input-card">
            <TextField
              label="Nome do arquivo para download"
              hint="Informe a extensão original quando o Base64 não tiver MIME, por exemplo: relatorio.xlsx, imagem.webp ou arquivo.xyz."
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="conteudo.bin"
              autoComplete="off"
              spellCheck="false"
              mono
            />
            <textarea
              className="base64-input mono"
              value={source}
              onChange={handleSourceChange}
              placeholder="data:image/jpeg;base64,... ou 0xFFD8FFE0...FFD9"
              spellCheck="false"
              autoComplete="off"
              aria-label="Conteúdo Base64 para identificar"
            />
            <div className="base64-input__footer">
              <span className="muted">{source.length ? `${formatBytes(source.length)} de entrada` : 'Nada carregado'}</span>
              <span className="muted">Limite: 96 MB de texto</span>
            </div>
          </Card>
        </DropZone>

        <Card title="Resultado" subtitle={meta ? `${meta.format} · ${meta.mime}` : 'Aguardando uma entrada válida.'} className="base64-result-card" bodyClassName="base64-result-card__body">
          {error && <Alert kind="error" title="Entrada rejeitada">{error}</Alert>}
          {!error && !hasResult && <EmptyState icon={mdiCodeBraces} title="Nenhum conteúdo identificado" description="O resultado aparecerá aqui sem interpretar conteúdo como HTML ou executar arquivos." />}
          {hasResult && (
            <>
              <div className="base64-meta">
                <MetaRow label="Tipo detectado" value={meta.mime} />
                <MetaRow label="Tamanho" value={formatBytes(meta.byteLength)} />
                <MetaRow label="Formato" value={meta.format} />
                {meta.dimensions && <MetaRow label="Dimensões" value={`${meta.dimensions.width} × ${meta.dimensions.height} px`} />}
              </div>
              {isImage && meta.mime !== 'image/svg+xml' && <img className="base64-image" src={previewUrl} alt={`Prévia da imagem ${meta.format}`} decoding="async" />}
              {isText && (
                <div className="base64-text-preview">
                  <div className="base64-preview-actions">
                    <Tag variant="success">Renderizado como texto seguro</Tag>
                    <IconButton icon={mdiContentCopy} label="Copiar prévia textual" onClick={copyPreview} size="sm" />
                  </div>
                  <pre>{preview}</pre>
                  {previewTruncated && <p className="muted">Prévia limitada a {formatBytes(MAX_PREVIEW_CHARS)}. O download original mantém todo o conteúdo.</p>}
                </div>
              )}
              {!isImage && !isText && (
                <div className="base64-binary-note">
                  <Tag variant="warning">Binário</Tag>
                  <p>O conteúdo não é renderizado para evitar execução acidental. Baixe o original para abrir no aplicativo apropriado.</p>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="base64-status mono" role="status" aria-live="polite">
        <span className={hasResult ? 'is-ok' : ''}><span className="base64-status__dot" />{busy ? 'decodificando localmente…' : hasResult ? 'conteúdo disponível apenas nesta sessão' : 'aguardando entrada'}</span>
        <span>nenhum dado persistido</span>
      </div>
    </div>
  )
}
