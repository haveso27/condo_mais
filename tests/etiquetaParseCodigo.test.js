import { test } from 'node:test'
import assert from 'node:assert/strict'
import { interpretarCodigo, validadorCep } from '../src/features/portaria/etiqueta/parseCodigo.js'

test('validador do CEP bate com o exemplo dos Correios (71010050 -> 6)', () => {
  assert.equal(validadorCep('71010050'), 6)
})

test('rastreio puro dos Correios', () => {
  const r = interpretarCodigo('PH297898709BR')
  assert.equal(r.tipo, 'correios-rastreio')
  assert.equal(r.rastreio, 'PH297898709BR')
})

test('Data Matrix dos Correios com validador correto', () => {
  // 71010050 + 00000 + 01001000 + 00000 + 7? calculamos o validador do CEP destino
  const v = validadorCep('71010050')
  const texto = `71010050` + `00123` + `01001000` + `00000` + v + `51` + `PH297898709BR`
  const r = interpretarCodigo(texto)
  assert.equal(r.tipo, 'correios-datamatrix')
  assert.equal(r.confianca, 'alta')
  assert.equal(r.cepDestino, '71010050')
  assert.equal(r.rastreio, 'PH297898709BR')
})

test('JSON estilo Mercado Livre', () => {
  const r = interpretarCodigo('{"id":"45123456789","sender_id":123,"hash_code":"abc"}')
  assert.equal(r.transportadora, 'Mercado Livre')
  assert.equal(r.idEnvio, '45123456789')
})

test('código desconhecido não quebra', () => {
  const r = interpretarCodigo('qualquer-coisa-123')
  assert.equal(r.tipo, 'desconhecido')
})

test('vazio', () => {
  assert.equal(interpretarCodigo('   ').tipo, 'vazio')
})
