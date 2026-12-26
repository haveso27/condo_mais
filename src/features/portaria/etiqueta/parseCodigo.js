// Interpreta o TEXTO cru que o leitor devolveu (QR, Data Matrix ou código de barras).
// Função pura: entra string, sai objeto. Sem React, sem câmera -> fácil de testar.
//
// IMPORTANTE: um código de etiqueta quase nunca carrega nome do comprador.
// Ele carrega um IDENTIFICADOR (rastreio, id do envio) e, no caso dos Correios,
// o CEP. Por isso o retorno diz o que foi reconhecido e com qual confiança.

// Sem \b de propósito: no Data Matrix o rastreio vem colado em dígitos (...51PH297898709BR),
// e entre dígito e letra não existe "fronteira de palavra".
const RE_RASTREIO_CORREIOS = /([A-Z]{2}\d{9}BR)/

// Validador do CEP de destino (guia de endereçamento dos Correios):
// soma os 8 dígitos e subtrai do múltiplo de 10 imediatamente superior.
export function validadorCep(cep8) {
  const soma = [...cep8].reduce((acc, d) => acc + Number(d), 0)
  return (10 - (soma % 10)) % 10
}

function tentarCorreiosDataMatrix(texto) {
  // Início do layout: CEP destino (8) + complemento (5) + CEP origem (8)
  // + complemento (5) + validador (1) + IDV (2) = 29 caracteres numéricos.
  const m = texto.match(/^(\d{8})(\d{5})(\d{8})(\d{5})(\d)(\d{2})/)
  if (!m) return null
  const [, cepDestino, , cepOrigem, , validador, idv] = m
  const validadorOk = validadorCep(cepDestino) === Number(validador)
  const rastreio = texto.match(RE_RASTREIO_CORREIOS)?.[1] ?? null
  return {
    transportadora: 'Correios',
    tipo: 'correios-datamatrix',
    // Se o validador bate, é muito provável que seja mesmo o Data Matrix dos Correios.
    confianca: validadorOk ? 'alta' : 'baixa',
    rastreio,
    cepDestino,
    cepOrigem,
    idv, // 51 = encomenda, 81 = malote
  }
}

function tentarJson(texto) {
  if (!texto.trim().startsWith('{')) return null
  try {
    const obj = JSON.parse(texto)
    // Formato observado em etiquetas do Mercado Livre (id do envio + vendedor + hash).
    // Não é documentado oficialmente: confirme com leituras reais (veja o histórico).
    if (obj && (obj.id || obj.sender_id)) {
      return {
        transportadora: 'Mercado Livre',
        tipo: 'mercado-livre-json',
        confianca: 'media',
        idEnvio: obj.id != null ? String(obj.id) : null,
        remetenteId: obj.sender_id != null ? String(obj.sender_id) : null,
        bruto: obj,
      }
    }
  } catch {
    // não era JSON de verdade: segue para os próximos testes
  }
  return null
}

export function interpretarCodigo(textoCru) {
  const texto = (textoCru ?? '').trim()
  if (!texto) return { tipo: 'vazio', confianca: 'nenhuma' }

  // 1) Rastreio puro dos Correios (ex.: PH297898709BR), comum no código de barras.
  const puro = texto.toUpperCase().match(/^[A-Z]{2}\d{9}BR$/)
  if (puro) {
    return { transportadora: 'Correios', tipo: 'correios-rastreio', confianca: 'alta', rastreio: puro[0] }
  }

  // 2) Data Matrix dos Correios, 3) JSON do Mercado Livre
  const correios = tentarCorreiosDataMatrix(texto)
  if (correios) return correios
  const json = tentarJson(texto)
  if (json) return json

  // 4) Shopee Xpress costuma começar com SPX (confirmar com etiquetas reais).
  if (/^SPX/i.test(texto)) {
    return { transportadora: 'Shopee Xpress', tipo: 'spx-rastreio', confianca: 'media', rastreio: texto.toUpperCase() }
  }

  // 5) Rastreio dos Correios escondido dentro de um texto maior.
  const dentro = texto.toUpperCase().match(RE_RASTREIO_CORREIOS)
  if (dentro) {
    return { transportadora: 'Correios', tipo: 'correios-rastreio', confianca: 'media', rastreio: dentro[1] }
  }

  // 6) Não reconhecido: devolve o texto como código opaco para a portaria registrar mesmo assim.
  return { tipo: 'desconhecido', confianca: 'baixa', rastreio: texto.length <= 40 ? texto : null }
}
