import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { JSDOM } from 'jsdom'
import { createTestServer } from './viteTestServer.js'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Event = dom.window.Event
globalThis.sessionStorage = dom.window.sessionStorage
globalThis.IS_REACT_ACT_ENVIRONMENT = true
// jsdom não rola listas; o chat chama scrollTo ao receber mensagens
dom.window.HTMLElement.prototype.scrollTo = () => {}

const { act, cleanup, fireEvent, render } = await import('@testing-library/react')
const server = await createTestServer()
const { default: AssistantChat } = await server.ssrLoadModule('/src/components/AssistantChat.jsx')
const realFetch = globalThis.fetch

test.afterEach(() => { cleanup(); mock.timers.reset(); globalThis.fetch = realFetch })
test.after(async () => { await server.close(); dom.window.close() })

async function perguntar(view) {
  fireEvent.click(view.getByRole('button', { name: 'Abrir assistente virtual' }))
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Tem alguma encomenda para mim?' })) })
}

test('enquanto o assistente acorda, o chat pede um instante em vez de mostrar erro', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  // Primeiro o serviço ainda dormindo (503); depois a resposta fica pendente, como num serviço subindo
  let chamadas = 0
  let responder
  globalThis.fetch = async () => {
    chamadas += 1
    if (chamadas === 1) return { ok: false, status: 503, json: async () => ({}), text: async () => '' }
    return new Promise((resolve) => { responder = resolve })
  }
  const view = render(React.createElement(AssistantChat))
  await perguntar(view)
  assert.ok(view.getByText('Consultando…'))
  assert.equal(view.queryByRole('alert'), null)

  // 6 s depois: o texto pede um instante; a segunda tentativa já saiu
  await act(async () => { mock.timers.tick(6_000) })
  assert.ok(view.getByText('Só um instante, estou buscando suas informações…'))
  assert.equal(chamadas, 2)
  assert.equal(view.queryByRole('alert'), null)

  await act(async () => { mock.timers.tick(30_000) })
  assert.ok(view.getByText('Está demorando um pouco mais que o normal, mas já vou responder…'))

  // O serviço acordou: a resposta entra no chat e o aviso de espera some
  await act(async () => { responder({ ok: true, status: 200, json: async () => ({}), text: async () => JSON.stringify({ resposta: 'Não há encomendas aguardando.' }) }) })
  assert.ok(view.getByText('Não há encomendas aguardando.'))
  assert.equal(view.queryByText(/Está demorando/), null)
  assert.equal(view.queryByRole('alert'), null)
})

test('erro que não melhora esperando aparece na hora', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ mensagem: 'O assistente virtual está disponível apenas para moradores.' }), text: async () => '' })
  const view = render(React.createElement(AssistantChat))
  await perguntar(view)
  assert.match(view.getByRole('alert').textContent, /apenas para moradores/)
})
