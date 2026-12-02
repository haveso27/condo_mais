import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, setToken } from '../src/services/api.js'
import { ESPERA_MAXIMA_MS, INTERVALO_MS, perguntarAoAssistente, toMensagens } from '../src/services/assistenteApi.js'

// sessionStorage mínimo para o Node
const storage = new Map()
globalThis.sessionStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) }

function fakeFetch(status, body) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }
  }
  return { fetchImpl, calls }
}

test('converte o histórico do chat para o contrato da API', () => {
  assert.deepEqual(toMensagens([{ role: 'assistant', text: 'Olá' }, { role: 'user', text: 'Tem encomenda?' }]), [
    { papel: 'ASSISTENTE', texto: 'Olá' },
    { papel: 'USUARIO', texto: 'Tem encomenda?' },
  ])
})

test('envia a conversa com o token e devolve a resposta do assistente', async () => {
  setToken('token-morador')
  const { fetchImpl, calls } = fakeFetch(200, { resposta: 'Sim, há 1 encomenda aguardando retirada.' })
  const resposta = await perguntarAoAssistente([{ role: 'user', text: 'Tem alguma encomenda para mim?' }], { fetchImpl })
  assert.equal(resposta, 'Sim, há 1 encomenda aguardando retirada.')
  assert.match(calls[0].url, /\/assistente\/mensagens$/)
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token-morador')
  assert.deepEqual(JSON.parse(calls[0].init.body), { mensagens: [{ papel: 'USUARIO', texto: 'Tem alguma encomenda para mim?' }] })
})

test('assistente desligado ou fora do ar vira mensagem de indisponibilidade', async () => {
  setToken('token-morador')
  // Sem tempo de espera: o erro aparece já na primeira resposta 503
  await assert.rejects(perguntarAoAssistente([{ role: 'user', text: 'Oi' }], { ...fakeFetch(503, {}), esperaMaxima: 0 }), (error) => error instanceof ApiError && error.status === 503 && /indisponível/.test(error.message))
})

test('erros de negócio do servidor chegam com a mensagem original, sem repetir a pergunta', async () => {
  setToken('token-morador')
  const forbidden = fakeFetch(403, { mensagem: 'O assistente virtual está disponível apenas para moradores.' })
  await assert.rejects(perguntarAoAssistente([{ role: 'user', text: 'Oi' }], { ...forbidden, esperar: async () => assert.fail('não deveria esperar') }), (error) => error.status === 403 && /apenas para moradores/.test(error.message))
  assert.equal(forbidden.calls.length, 1)
})

// Respostas em sequência e um relógio falso: cada espera avança o relógio, sem esperar de verdade
function sequencia(...passos) {
  const calls = []
  const fetchImpl = async () => {
    const passo = passos[Math.min(calls.length, passos.length - 1)]
    calls.push(passo)
    if (passo === 'sem-conexao') throw new TypeError('Failed to fetch')
    const [status, body] = passo
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }
  }
  let relogio = 0
  const esperas = []
  return { calls, esperas, options: { fetchImpl, agora: () => relogio, esperar: async (ms) => { esperas.push(ms); relogio += ms } } }
}

test('assistente acordando: repete a pergunta até ele responder, sem mostrar erro', async () => {
  setToken('token-morador')
  const { calls, esperas, options } = sequencia([503, {}], 'sem-conexao', [502, {}], [200, { resposta: 'Não há encomendas aguardando.' }])
  const tentativas = []
  const resposta = await perguntarAoAssistente([{ role: 'user', text: 'Tem encomenda?' }], { ...options, onNovaTentativa: (n) => tentativas.push(n) })
  assert.equal(resposta, 'Não há encomendas aguardando.')
  assert.equal(calls.length, 4)
  assert.deepEqual(esperas, [INTERVALO_MS, INTERVALO_MS, INTERVALO_MS])
  assert.deepEqual(tentativas, [2, 3, 4])
})

test('assistente que não acorda dentro da espera máxima: aí sim aparece o erro', async () => {
  setToken('token-morador')
  const { calls, options } = sequencia([503, {}])
  await assert.rejects(perguntarAoAssistente([{ role: 'user', text: 'Oi' }], options), (error) => error.status === 503 && /indisponível/.test(error.message))
  // 90 s de espera em intervalos de 5 s: a primeira tentativa e mais 18
  assert.equal(calls.length, ESPERA_MAXIMA_MS / INTERVALO_MS + 1)
})
