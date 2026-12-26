import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { JSDOM } from 'jsdom'
import { createTestServer } from './viteTestServer.js'
import { MORADORES } from './etiquetaMoradores.js'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Event = dom.window.Event
globalThis.File = dom.window.File
globalThis.sessionStorage = dom.window.sessionStorage
dom.window.HTMLElement.prototype.scrollIntoView = () => {}

process.env.VITE_API_URL = 'http://api.test'
const server = await createTestServer()
delete process.env.VITE_API_URL
const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react')
const { MemoryRouter } = await import('react-router-dom')
const { AppDataProvider } = await server.ssrLoadModule('/src/context/AppDataContext.jsx')
const { default: EntityPage } = await server.ssrLoadModule('/src/pages/desktop/EntityPage.jsx')
const { default: EtiquetaScanner } = await server.ssrLoadModule('/src/components/EtiquetaScanner.jsx')
const { limparDestinatarios } = await server.ssrLoadModule('/src/services/destinatariosApi.js')

const jwt = (claims) => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'HS256' })}.${encode(claims)}.assinatura`
}

const DESTINATARIOS = [
  { usuarioId: 'u-1', nome: 'Maria Silva', apartamentoId: 'a-0101', apartamentoNumero: '0101', torreId: 't-n', torreNome: 'Torre Norte' },
  { usuarioId: 'u-2', nome: 'Maria Silva', apartamentoId: 'a-0202', apartamentoNumero: '0202', torreId: 't-b', torreNome: 'Bloco B' },
]

function fakeApi(perfil = 'PORTARIA') {
  const calls = []
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname
    calls.push(path)
    const reply = (payload) => ({ ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) })
    if (path === '/usuarios/me') return reply({ id: 'u-p', nome: 'Porteiro', perfil, status: 'ATIVO', configuracaoInicial: 'CONCLUIDA', condominioNome: 'Residencial', primeiroAcessoPendente: false })
    if (path === '/portaria/encomendas/destinatarios') return reply(DESTINATARIOS)
    if (path === '/condominios/torres') return reply([{ id: 't-n', nome: 'Torre Norte' }, { id: 't-b', nome: 'Bloco B' }])
    if (path === '/condominios/apartamentos') return reply([{ id: 'a-0101', numero: '0101', torreId: 't-n', status: 'OCUPADO' }, { id: 'a-0202', numero: '0202', torreId: 't-b', status: 'OCUPADO' }])
    return reply([])
  }
  return calls
}

const leitura = (extra = {}) => ({
  valores: { rastreio: 'PH297898709BR', transportadora: 'Correios', torre: '', apto: '', moradorId: '' },
  morador: null,
  candidatos: [{ morador: MORADORES[0], score: 1 }, { morador: MORADORES[5], score: 1 }],
  origemRastreio: 'codigo', codigo: { texto: 'PH297898709BR', formato: 'CODE_128' }, erroOcr: '', tempos: { preparoMs: 10, leituraMs: 20 },
  textoOcr: 'TEXTO PRIVADO DA ETIQUETA',
  ...extra,
})

const foto = () => new File(['x'], 'etiqueta.jpg', { type: 'image/jpeg' })
const escolherFoto = (container) => fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [foto()] } })

test.beforeEach(() => limparDestinatarios())
test.afterEach(() => { cleanup(); sessionStorage.clear() })
test.after(async () => { await server.close(); dom.window.close() })

test('empate: pergunta quem é o destinatário, oferece os candidatos e não decide sozinho', async () => {
  fakeApi()
  sessionStorage.setItem('condoplus.token', jwt({ perfil: 'PORTARIA', condominio_id: 'c-1', exp: Math.floor(Date.now() / 1000) + 3600 }))
  const resultados = []
  const escolhidos = []
  const { container } = render(React.createElement(EtiquetaScanner, { units: [], recipient: null, processar: async () => leitura(), onResult: (r) => resultados.push(r), onPick: (m) => escolhidos.push(m), onRejectRecipient() {} }))
  escolherFoto(container)
  await waitFor(() => screen.getByText('Quem é o destinatário?'))
  assert.equal(resultados.length, 1)
  assert.equal(escolhidos.length, 0) // nunca escolhe sozinho
  const botoes = screen.getAllByRole('button').filter((b) => b.className.includes('etiqueta__candidato'))
  assert.equal(botoes.length, 2)
  fireEvent.click(botoes[1])
  assert.equal(escolhidos[0].id, MORADORES[5].id)
  assert.match(screen.getByText(/Transportadora:/).textContent, /Correios/)
})

test('sem rastreio avisa; o diagnóstico fica recolhido e não mostra o texto lido', async () => {
  fakeApi()
  sessionStorage.setItem('condoplus.token', jwt({ perfil: 'PORTARIA', condominio_id: 'c-1', exp: Math.floor(Date.now() / 1000) + 3600 }))
  const { container } = render(React.createElement(EtiquetaScanner, { units: [], recipient: { id: 'x', nome: 'Ana Beatriz Oliveira' }, processar: async () => leitura({ valores: { rastreio: '', transportadora: '', torre: '', apto: '0302', moradorId: 'x' } }), onResult() {}, onPick() {}, onRejectRecipient() {} }))
  escolherFoto(container)
  await waitFor(() => screen.getByText(/Não consegui ler o código de rastreio/))
  assert.match(container.textContent, /Destinatário: Ana Beatriz Oliveira/)
  const detalhes = container.querySelector('details.etiqueta__diagnostico')
  assert.ok(detalhes)
  assert.equal(detalhes.open, false)
  assert.equal(container.textContent.includes('TEXTO PRIVADO'), false)
})

test('portaria: se a leitura falha, o formulário manual continua funcionando e nada fica marcado', async () => {
  const calls = fakeApi()
  sessionStorage.setItem('condoplus.token', jwt({ perfil: 'PORTARIA', condominio_id: 'c-1', exp: Math.floor(Date.now() / 1000) + 3600 }))
  const { container } = render(React.createElement(AppDataProvider, null, React.createElement(MemoryRouter, null, React.createElement(EntityPage, { role: 'portaria', type: 'encomendasPortaria' }))))
  fireEvent.click(await screen.findByRole('button', { name: '+ Registrar encomenda' }))
  await screen.findByRole('button', { name: /Escanear etiqueta/ })
  await waitFor(() => assert.ok(calls.includes('/portaria/encomendas/destinatarios')))
  // jsdom não tem createImageBitmap: a leitura real falha, como num aparelho sem suporte
  escolherFoto(container.ownerDocument.body)
  await waitFor(() => screen.getByText(/Não consegui ler a etiqueta/))
  const codigo = screen.getByLabelText(/Código \/ identificação/)
  fireEvent.change(codigo, { target: { value: 'BR123' } })
  assert.equal(codigo.value, 'BR123')
  assert.equal(document.querySelector('.auto-tag'), null)
})

test('administração só consulta: não tem registrar nem leitor de etiqueta', async () => {
  const calls = fakeApi('ADMIN')
  sessionStorage.setItem('condoplus.token', jwt({ perfil: 'ADMIN', condominio_id: 'c-1', exp: Math.floor(Date.now() / 1000) + 3600 }))
  render(React.createElement(AppDataProvider, null, React.createElement(MemoryRouter, null, React.createElement(EntityPage, { role: 'admin', type: 'encomendasAdmin' }))))
  await screen.findByRole('heading', { name: 'Encomendas' })
  assert.equal(screen.queryByRole('button', { name: /Registrar encomenda/ }), null)
  assert.equal(screen.queryByRole('button', { name: /Escanear etiqueta/ }), null)
  assert.equal(calls.includes('/portaria/encomendas/destinatarios'), false)
})
