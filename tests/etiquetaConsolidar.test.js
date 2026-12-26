import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consolidar, valoresDoMorador } from '../src/features/portaria/etiqueta/consolidar.js'
import { MORADORES, UNIDADES } from './etiquetaMoradores.js'

// Texto como o OCR devolveria numa etiqueta fictícia dos Correios
const OCR = `goi
Av. Brasil 1500 - Sao Paulo SP - 01000-000
DESTINATARIO
Carlos Eduardo Lima
Rua das Flores, 100 - Bloco B Apto 205
Boa Viagem
RECIFE - PE 51020-000
ND
PH297898709BR
SEDEX 0,350 kg`

const consolidarTexto = (textoOcr, extra = {}) => consolidar({ codigo: null, textoOcr, moradores: MORADORES, unidades: UNIDADES, ...extra })

test('uma etiqueta: preenche rastreio, transportadora, torre, apto e destinatário', () => {
  const codigo = { texto: 'PH297898709BR', formato: 'CODE_128' }
  const r = consolidar({ codigo, textoOcr: OCR, moradores: MORADORES, unidades: UNIDADES })
  // torre e apto saem do cadastro (com os zeros), não do que está impresso
  assert.deepEqual(r.valores, { rastreio: 'PH297898709BR', transportadora: 'Correios', torre: 'Bloco B', apto: '0205', moradorId: 'u4' })
  assert.equal(r.auto.moradorId, true)
  assert.equal(r.morador.id, 'u4')
})

test('se o leitor não pegou o código, usa o rastreio impresso lido pelo OCR', () => {
  const r = consolidarTexto(OCR)
  assert.equal(r.valores.rastreio, 'PH297898709BR')
  assert.equal(r.valores.transportadora, 'Correios')
  assert.equal(r.origemRastreio, 'texto')
})

test('remetente com nome de morador não vira destinatário', () => {
  const r = consolidarTexto('REMETENTE\nMaria Aparecida da Silva\nDESTINATARIO\nCarlos Eduardo Lima\nBL B AP 205')
  assert.equal(r.valores.moradorId, 'u4')
})

test('empate real (mesmo nome em unidades diferentes): não escolhe sozinho, oferece os candidatos', () => {
  const moradores = [
    { id: 'm1', nome: 'Maria Silva', apartamentoId: 'a1', torre: 'Torre A', apto: '0101' },
    { id: 'm2', nome: 'Maria Silva', apartamentoId: 'a2', torre: 'Torre B', apto: '0202' },
  ]
  const r = consolidar({ codigo: null, textoOcr: 'DESTINATARIO\nMaria Silva', moradores, unidades: [] })
  assert.equal(r.valores.moradorId, '')
  assert.equal(r.valores.apto, '') // sem destinatário certo e sem unidade impressa: nada a preencher
  assert.equal(r.candidatos.length, 2)
  assert.equal(r.morador, null)
})

test('o nome mais completo vence o parecido (Paulo Henrique Souza x ... Souza Filho)', () => {
  const moradores = [
    { id: 'p1', nome: 'Paulo Henrique Souza', apartamentoId: 'a1', torre: 'Torre A', apto: '0101' },
    { id: 'p2', nome: 'Paulo Henrique Souza Filho', apartamentoId: 'a2', torre: 'Torre A', apto: '0102' },
  ]
  const r = consolidar({ codigo: null, textoOcr: 'DESTINATARIO\nPaulo Henrique Souza', moradores, unidades: [] })
  assert.equal(r.valores.moradorId, 'p1')
})

test('ninguém reconhecido: aproveita bloco/apto impressos que existem no cadastro e não inventa destinatário', () => {
  const r = consolidarTexto('DESTINATARIO\nFulano Qualquer\nBloco C apto 103')
  assert.equal(r.valores.moradorId, '')
  assert.equal(r.valores.torre, 'Bloco C')
  assert.equal(r.valores.apto, '0103')
})

test('unidade impressa que não existe no cadastro não preenche nada', () => {
  const r = consolidarTexto('DESTINATARIO\nFulano Qualquer\nBloco C Apto 999')
  assert.equal(r.valores.torre, '')
  assert.equal(r.valores.apto, '')
})

test('nada legível: nenhum campo preenchido', () => {
  const r = consolidarTexto('')
  assert.deepEqual(r.auto, {})
})

test('valoresDoMorador usa torre e unidade do cadastro; sem torre (edifício) fica vazio', () => {
  assert.deepEqual(valoresDoMorador({ id: 7, nome: 'X', torre: '', apto: '0304' }), { torre: '', apto: '0304', moradorId: '7' })
})
