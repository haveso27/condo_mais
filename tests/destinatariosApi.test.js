import test from 'node:test'
import assert from 'node:assert/strict'
import { setToken } from '../src/services/api.js'
import { carregarDestinatarios, limparDestinatarios, toDestinatario } from '../src/services/destinatariosApi.js'

const storage = new Map()
globalThis.sessionStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) }
globalThis.window = new EventTarget()

function fakeFetch(respostas) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    const [status, body] = respostas[Math.min(calls.length - 1, respostas.length - 1)]
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }
  }
  return { fetchImpl, calls }
}

const dto = { usuarioId: 'u-1', nome: 'Carlos Eduardo Lima', apartamentoId: 'a-1', apartamentoNumero: '0205', torreId: 't-1', torreNome: 'Bloco B' }

test('destinatário da API vira morador do leitor; sem torre (edifício) fica vazio', () => {
  assert.deepEqual(toDestinatario(dto), { id: 'u-1', nome: 'Carlos Eduardo Lima', apartamentoId: 'a-1', apto: '0205', torre: 'Bloco B' })
  assert.equal(toDestinatario({ ...dto, torreId: null, torreNome: null }).torre, '')
})

test('carrega da rota da portaria, com o token, e reaproveita a lista nas fotos seguintes', async () => {
  limparDestinatarios()
  setToken('token-a')
  const { fetchImpl, calls } = fakeFetch([[200, [dto]]])
  const primeira = await carregarDestinatarios({ fetchImpl })
  const segunda = await carregarDestinatarios({ fetchImpl })
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /\/portaria\/encomendas\/destinatarios$/)
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token-a')
  assert.equal(primeira[0].nome, 'Carlos Eduardo Lima')
  assert.equal(segunda, primeira)
})

test('outro login não reaproveita a lista do anterior', async () => {
  limparDestinatarios()
  setToken('token-a')
  const { fetchImpl, calls } = fakeFetch([[200, [dto]], [200, []]])
  await carregarDestinatarios({ fetchImpl })
  setToken('token-b')
  const lista = await carregarDestinatarios({ fetchImpl })
  assert.equal(calls.length, 2)
  assert.deepEqual(lista, [])
})

test('falha não fica guardada: a próxima tentativa busca de novo', async () => {
  limparDestinatarios()
  setToken('token-a')
  const { fetchImpl, calls } = fakeFetch([[403, { mensagem: 'Sem permissão' }], [200, [dto]]])
  await assert.rejects(carregarDestinatarios({ fetchImpl }), (e) => e.status === 403)
  const lista = await carregarDestinatarios({ fetchImpl })
  assert.equal(calls.length, 2)
  assert.equal(lista.length, 1)
})
