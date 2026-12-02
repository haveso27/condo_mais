import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { JSDOM } from 'jsdom'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createTestServer } from './viteTestServer.js'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Event = dom.window.Event

const { cleanup, fireEvent, render } = await import('@testing-library/react')
const server = await createTestServer()
const { default: Brand } = await server.ssrLoadModule('/src/components/Brand.jsx')

test.afterEach(() => cleanup())
test.after(async () => { await server.close(); dom.window.close() })

function renderAt(path, brandProps) {
  return render(React.createElement(MemoryRouter, { initialEntries: [path] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/morador', element: React.createElement('p', null, 'Início do morador') }),
      React.createElement(Route, { path: '*', element: React.createElement('div', null, React.createElement(Brand, brandProps), React.createElement('p', null, 'Outra tela')) }))))
}

test('logo com destino leva ao início da área ao ser clicada', () => {
  let clicked = false
  const view = renderAt('/morador/chamados', { inverse: true, to: '/morador', onClick: () => { clicked = true } })
  const link = view.getByRole('link', { name: 'Condo+, ir para o início' })
  assert.equal(link.getAttribute('href'), '/morador')
  fireEvent.click(link)
  assert.ok(view.getByText('Início do morador'))
  assert.equal(clicked, true)
})

test('logo sem destino continua sendo só imagem, sem link', () => {
  const view = renderAt('/qualquer', {})
  assert.equal(view.queryByRole('link'), null)
  assert.ok(view.getByAltText('Condo+'))
})
