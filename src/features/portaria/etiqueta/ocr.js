// OCR da parte IMPRESSA da etiqueta. Roda 100% no navegador (a foto não sai do aparelho).
import { createWorker } from 'tesseract.js'

// Worker, motor (.wasm) e modelo de português ficam no próprio site, em public/ocr (nada de CDN):
// a portaria funciona com internet ruim e nenhum dado vai a terceiros. VITE_OCR_BASE só é
// necessário se esses arquivos forem servidos de outro lugar.
const BASE = import.meta.env?.VITE_OCR_BASE || '/ocr'
const opcoesLocais = { workerPath: `${BASE}/worker.min.js`, corePath: `${BASE}/core`, langPath: `${BASE}/lang`, gzip: true }

// Um único worker, criado uma vez e reaproveitado. Criar custa alguns segundos (carrega o
// modelo); por isso `aquecerOcr()` é chamado quando o leitor abre, ANTES da primeira foto.
let workerPromise = null
export function aquecerOcr() {
  workerPromise ??= createWorker('por', 1, opcoesLocais).catch((e) => {
    workerPromise = null // permite tentar de novo se a primeira tentativa falhou
    throw e
  })
  return workerPromise
}

// Devolve o texto lido. Ele nunca é enviado a lugar nenhum nem escrito no console (pode ter nome e endereço).
export async function lerTexto(canvas) {
  const worker = await aquecerOcr()
  const { data } = await worker.recognize(canvas)
  return data.text
}
