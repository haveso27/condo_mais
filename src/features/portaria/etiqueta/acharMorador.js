// Casa o TEXTO impresso na etiqueta (lido por OCR) com os moradores do condomínio.
// Funções puras. `moradores` vem de GET /portaria/encomendas/destinatarios, que o servidor já filtra
// pelo condomínio do token (nunca uma lista global): { id, nome, apartamentoId, apto, torre }.
//
// O nome do morador é o critério principal. A unidade (apto/torre) só dá um bônus de desempate:
// o OCR erra números com facilidade, e o nome é o que mais resiste a uma foto ruim.

const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])
// Palavras que aparecem no nome de uma torre mas não a distinguem ("Torre Norte" -> "norte")
const GENERICAS_TORRE = new Set(['torre', 'bloco', 'bl', 'rua', 'edificio', 'edif', 'ed', 'quadra', 'qd', 'condominio'])

export function normalizar(texto) {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // tira acentos
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokensDoNome(nome) {
  return normalizar(nome)
    .split(' ')
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
}

const semZerosAEsquerda = (valor) => valor.replace(/^0+(?=.)/, '')

// Número de unidade comparável. O Setup Wizard gera "andar + separador + sequência" com zeros à esquerda,
// então a mesma unidade pode ser impressa de formas diferentes: "0205", "205" e "2-05" viram "205";
// "0-05" e "005" viram "5"; "001" vira "1".
export function normalizarUnidade(valor) {
  return semZerosAEsquerda(normalizar(valor).replace(/\s/g, ''))
}

// Texto para procurar unidade: minúsculas, sem acentos e sem º/°, mas mantendo "-", "/" e "." que fazem
// parte de "0-05" e de "Ap."
function textoParaUnidade(texto) {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[ºª°]/g, '')
    .replace(/[^a-z0-9\s\-/.]/g, ' ')
}

// "apto 205", "ap. 0205", "apartamento n 12", "AP205", "casa 12", "unidade 0-05". O número tem no máximo 4 dígitos
// por parte e nada de letras coladas depois (não confundir com o CEP "51020-000" que costuma vir na linha de baixo).
const RE_APTO = /(?<![a-z0-9])(?:apartamento|apto|apt|ap|unidade|casa|cs)(?![a-z])\.?\s*(?:n\.?\s*(?=\d))?(\d{1,4}(?:[-/]\d{1,4})?[a-z]?)(?![a-z0-9])/
// "bloco B", "torre norte", "ed. atlantico", "rua 3", "quadra 7": pega a palavra seguinte ao marcador
const RE_TORRE = /(?<![a-z0-9])(?:bloco|bl|torre|edificio|edif|ed|rua|quadra|qd)(?![a-z])\.?\s*(?:n\.?\s*(?=\d))?([a-z0-9]+)/g

// Extrai dicas de unidade do texto: { apto, torre, torres }.
// `apto` já normalizado (sem zeros e separadores); `torres` traz todas as palavras que seguiram um marcador de
// torre/rua (um endereço pode ter "Rua das Flores" e "Bloco B"), e `torre` é a primeira de bloco/torre/edifício
// quando houver, senão a primeira que apareceu.
export function extrairUnidade(texto) {
  const t = textoParaUnidade(texto)
  const apto = t.match(RE_APTO)?.[1]
  const marcadas = [...t.matchAll(RE_TORRE)].map((m) => ({ marcador: m[0].match(/^[a-z]+/)[0], token: semZerosAEsquerda(m[1]) }))
  const torres = marcadas.map((m) => m.token)
  const principal = marcadas.find((m) => !['rua', 'quadra', 'qd'].includes(m.marcador)) ?? marcadas[0]
  return { apto: apto ? normalizarUnidade(apto) : null, torre: principal?.token ?? null, torres }
}

// A torre cadastrada ("Torre Norte", "Bloco B", "Rua das Flores") aparece na etiqueta?
// Nome curto ou numérico ("b", "2") só vale depois de um marcador ("Bloco B"); nome distintivo vale em qualquer lugar.
export function torreBate(torreNome, dica, textoNormalizado) {
  const distintivo = normalizar(torreNome).split(' ').filter((t) => t && !GENERICAS_TORRE.has(t)).join(' ')
  if (!distintivo) return false
  if (dica.torres?.includes(semZerosAEsquerda(distintivo))) return true
  if (distintivo.length <= 2 || /^\d+$/.test(distintivo)) return false
  return ` ${textoNormalizado} `.includes(` ${distintivo} `)
}

// Pontua cada morador. Regra: nome pesa mais; bater a unidade dá um bônus.
export function acharMoradores(textoEtiqueta, moradores) {
  const textoNorm = normalizar(textoEtiqueta)
  const palavras = new Set(textoNorm.split(' '))
  const dica = extrairUnidade(textoEtiqueta)

  const candidatos = moradores
    .map((m) => {
      const tokens = tokensDoNome(m.nome)
      const achados = tokens.filter((t) => palavras.has(t))
      const scoreNome = tokens.length ? achados.length / tokens.length : 0

      const bateApto = Boolean(dica.apto) && normalizarUnidade(m.apto) === dica.apto
      const bateTorre = Boolean(m.torre) && torreBate(m.torre, dica, textoNorm)
      // Sem teto em 1: dois moradores com o mesmo nome completo só se desempatam pela unidade impressa
      const bonus = (bateApto ? 0.15 : 0) + (bateTorre ? 0.1 : 0)

      return { morador: m, tokensAchados: achados.length, score: scoreNome + bonus }
    })
    // exige pelo menos 2 palavras do nome batendo: "Maria" sozinho dá falso positivo demais
    .filter((c) => c.tokensAchados >= 2 && c.score >= 0.6)
    .sort((a, b) => b.score - a.score)

  return { candidatos, dicaUnidade: dica }
}

// Sem morador reconhecido, ainda dá para aproveitar "Bloco B / Apto 205" se a etiqueta tiver impresso E a unidade
// existir no condomínio. `unidades` são as unidades do cadastro ({ id, number, tower }). Só devolve quando há UMA:
// com o mesmo número em várias torres e sem torre legível, não chuta.
export function acharUnidade(textoEtiqueta, unidades) {
  const dica = extrairUnidade(textoEtiqueta)
  if (!dica.apto) return null
  const textoNorm = normalizar(textoEtiqueta)
  const mesmoNumero = unidades.filter((u) => normalizarUnidade(u.number) === dica.apto)
  const daTorre = mesmoNumero.filter((u) => u.tower && torreBate(u.tower, dica, textoNorm))
  if (daTorre.length === 1) return daTorre[0]
  const semTorre = mesmoNumero.filter((u) => !u.tower)
  if (!daTorre.length && semTorre.length === 1 && mesmoNumero.length === 1) return semTorre[0]
  return null
}

// Etiquetas têm REMETENTE e DESTINATÁRIO. Se o nome de um remetente coincidir com o de um
// morador, a sugestão sairia errada. Por isso, quando a palavra "destinatário" aparece,
// só olhamos do ponto em que ela aparece para baixo.
export function recortarDestinatario(texto) {
  const linhas = (texto ?? '').split('\n')
  const i = linhas.findIndex((l) => normalizar(l).includes('destinatario'))
  return i >= 0 ? linhas.slice(i).join('\n') : texto ?? ''
}

// Só preenche sozinho quando há UM candidato claramente melhor que os outros.
// Com empate (ex.: dois moradores com os mesmos sobrenomes), a portaria escolhe com um toque.
export function decidirAutomatico(candidatos, folga = 0.15) {
  const [a, b] = candidatos
  if (!a) return null
  // 1e-9: 1,15 - 1 dá 0,1499999... em ponto flutuante e não pode perder para uma folga de 0,15
  if (!b || a.score - b.score >= folga - 1e-9) return a.morador
  return null
}
