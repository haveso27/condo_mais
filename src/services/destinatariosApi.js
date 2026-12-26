import { apiGet, getToken } from './api.js'

// DestinatarioEncomendaDTO -> morador no formato do leitor de etiqueta (features/portaria/etiqueta).
// A API só manda o necessário para reconhecer a pessoa e a unidade; nunca CPF, e-mail ou telefone.
export function toDestinatario(dto) {
  return {
    id: dto.usuarioId,
    nome: dto.nome || '',
    apartamentoId: dto.apartamentoId || '',
    apto: dto.apartamentoNumero || '',
    torre: dto.torreNome || '',
  }
}

// A lista é do condomínio do token e serve a várias fotos seguidas: uma busca por sessão.
// A chave é o token, então outra pessoa logada (ou um novo login) nunca reaproveita a lista de outro condomínio.
let cache = { token: null, promessa: null }

export function limparDestinatarios() {
  cache = { token: null, promessa: null }
}

export function carregarDestinatarios(options) {
  const token = getToken()
  if (cache.promessa && cache.token === token) return cache.promessa
  const promessa = apiGet('/portaria/encomendas/destinatarios', {}, options)
    .then((lista) => (lista || []).map(toDestinatario))
    .catch((erro) => {
      // não guarda falha: a próxima foto tenta de novo
      if (cache.promessa === promessa) limparDestinatarios()
      throw erro
    })
  cache = { token, promessa }
  return promessa
}
