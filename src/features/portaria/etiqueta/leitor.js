// Fábrica do leitor ZXing, separada do componente para ficar uma só configuração.
import { BrowserMultiFormatReader } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'

// Só tentamos os formatos que existem em etiquetas de encomenda.
// Restringir a lista deixa a leitura mais rápida e reduz leituras erradas.
const FORMATOS = [
  BarcodeFormat.QR_CODE, // Mercado Livre e outros marketplaces
  BarcodeFormat.DATA_MATRIX, // Correios ("o QR quadradinho" da etiqueta)
  BarcodeFormat.CODE_128, // código de barras do rastreio
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.EAN_13,
  BarcodeFormat.PDF_417,
]

export function criarLeitor() {
  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, FORMATOS)
  hints.set(DecodeHintType.TRY_HARDER, true) // mais lento por frame, mas lê etiqueta amassada/pequena
  return new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 })
}

// Result do ZXing -> objeto simples que o resto do app entende.
export function resultadoParaLeitura(result) {
  return {
    texto: result.getText(),
    formato: BarcodeFormat[result.getBarcodeFormat()], // enum numérico -> nome ("QR_CODE")
  }
}
