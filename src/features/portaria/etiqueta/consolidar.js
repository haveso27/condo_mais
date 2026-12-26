// Junta o que veio do CÓDIGO (barras/QR/Data Matrix) com o que veio do TEXTO (OCR)
// e decide o que preencher sozinho. Função pura: é o "cérebro" do fluxo de uma foto só.
import { interpretarCodigo } from './parseCodigo.js'
import { acharMoradores, acharUnidade, decidirAutomatico, recortarDestinatario } from './acharMorador.js'

// O rastreio dos Correios também vem IMPRESSO embaixo do código de barras.
// Se o leitor não pegou o código, o OCR costuma pegar esse texto.
function rastreioNoTexto(texto) {
  for (const linha of (texto ?? '').toUpperCase().split('\n')) {
    const m = linha.replace(/\s/g, '').match(/[A-Z]{2}\d{9}BR/)
    if (m) return m[0]
  }
  return null
}

// O que um morador escolhido preenche. Torre e unidade saem do CADASTRO, exatamente como estão lá
// ("Torre Norte", "0205"), e nunca do texto da etiqueta: assim o formulário acha a unidade certa.
export function valoresDoMorador(morador) {
  return { torre: morador.torre ?? '', apto: morador.apto ?? '', moradorId: String(morador.id) }
}

// `moradores` vem de GET /portaria/encomendas/destinatarios (já filtrado pelo condomínio do token);
// `unidades` são as unidades do cadastro, para aproveitar "Bloco B / Apto 205" quando o nome não é reconhecido.
export function consolidar({ codigo, textoOcr, moradores, unidades = [] }) {
  const interpretado = codigo ? interpretarCodigo(codigo.texto) : null

  let rastreio = interpretado?.rastreio ?? interpretado?.idEnvio ?? ''
  let transportadora = interpretado?.transportadora ?? ''
  let origemRastreio = rastreio ? 'codigo' : null

  if (!rastreio) {
    const doTexto = rastreioNoTexto(textoOcr)
    if (doTexto) {
      rastreio = doTexto
      transportadora ||= 'Correios'
      origemRastreio = 'texto'
    }
  }

  const textoDestinatario = recortarDestinatario(textoOcr)
  const { candidatos, dicaUnidade } = acharMoradores(textoDestinatario, moradores)
  const morador = decidirAutomatico(candidatos)

  let torre = ''
  let apto = ''
  let moradorId = ''
  if (morador) {
    ;({ torre, apto, moradorId } = valoresDoMorador(morador))
  } else {
    // Sem morador certo, ainda aproveita "Bloco B / Apto 205" se estiver impresso E existir no condomínio
    const unidade = acharUnidade(textoOcr, unidades)
    torre = unidade?.tower ?? ''
    apto = unidade?.number ?? ''
  }

  const valores = { rastreio, transportadora, torre, apto, moradorId }
  // `auto` diz quais campos foram preenchidos pela máquina (ficam marcados na tela).
  const auto = Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== '').map(([k]) => [k, true]))

  return { valores, auto, morador, candidatos, dicaUnidade, origemRastreio, interpretado }
}
