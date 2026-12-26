import { prepararImagem } from './imagem.js'
import { criarLeitor, resultadoParaLeitura } from './leitor.js'
import { lerTexto } from './ocr.js'
import { consolidar } from './consolidar.js'

// Tenta achar o código na imagem reduzida (rápido) e, se falhar, na foto original (mais detalhe
// para códigos pequenos). Devolve null se não houver código legível: isso NÃO é erro.
async function lerCodigo(arquivo, canvas) {
  const leitor = criarLeitor()
  try {
    return resultadoParaLeitura(leitor.decodeFromCanvas(canvas))
  } catch {
    // segue para a foto original
  }
  const url = URL.createObjectURL(arquivo)
  try {
    return resultadoParaLeitura(await leitor.decodeFromImageUrl(url))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Uma foto -> tudo o que dá para preencher. A foto fica só na memória do aparelho: não é enviada nem guardada.
// `moradores` (destinatários do condomínio) e `unidades` (cadastro) ajudam a casar o texto com a unidade.
export async function processarEtiqueta(arquivo, { moradores, unidades }) {
  const t0 = performance.now()
  const canvas = await prepararImagem(arquivo)
  const t1 = performance.now()

  // Código e texto são lidos AO MESMO TEMPO: o OCR roda em outra thread (worker).
  let erroOcr = ''
  const [codigo, textoOcr] = await Promise.all([
    lerCodigo(arquivo, canvas),
    lerTexto(canvas).catch((e) => {
      erroOcr = e.message ?? String(e)
      return '' // sem OCR ainda dá para usar o código; o formulário só fica menos preenchido
    }),
  ])
  const t2 = performance.now()

  return {
    ...consolidar({ codigo, textoOcr, moradores, unidades }),
    codigo,
    textoOcr,
    erroOcr,
    tempos: { preparoMs: Math.round(t1 - t0), leituraMs: Math.round(t2 - t1) },
  }
}
