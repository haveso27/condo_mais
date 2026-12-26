import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acharMoradores, acharUnidade, decidirAutomatico, extrairUnidade, normalizar, normalizarUnidade, recortarDestinatario, torreBate } from '../src/features/portaria/etiqueta/acharMorador.js'
import { MORADORES, UNIDADES } from './etiquetaMoradores.js'

test('normalizar tira acento e pontuação', () => {
  assert.equal(normalizar('  João,  d’Ávila '), 'joao d avila')
})

test('normalizarUnidade ignora zeros à esquerda e separadores do Wizard', () => {
  assert.equal(normalizarUnidade('0205'), '205')
  assert.equal(normalizarUnidade('205'), '205')
  assert.equal(normalizarUnidade('2-05'), '205')
  assert.equal(normalizarUnidade('0-05'), '5')
  assert.equal(normalizarUnidade('001'), '1')
  assert.equal(normalizarUnidade('12A'), '12a')
  assert.equal(normalizarUnidade('000'), '0')
  assert.equal(normalizarUnidade(''), '')
})

test('extrai apto e bloco do texto', () => {
  const dica = extrairUnidade('Rua X, 10 - Bloco B Apto 205')
  assert.equal(dica.apto, '205')
  assert.equal(dica.torre, 'b') // o bloco ganha da rua mesmo vindo depois
})

test('extrai unidade em várias grafias', () => {
  assert.equal(extrairUnidade('AP 0205').apto, '205')
  assert.equal(extrairUnidade('Ap. 205').apto, '205')
  assert.equal(extrairUnidade('AP205').apto, '205')
  assert.equal(extrairUnidade('Apartamento nº 12').apto, '12')
  assert.equal(extrairUnidade('Apto 0-05').apto, '5')
  assert.equal(extrairUnidade('Unidade 2-05').apto, '205')
  assert.equal(extrairUnidade('Casa 12').apto, '12')
  assert.equal(extrairUnidade('Apto 12A').apto, '12a')
})

test('o CEP da linha de baixo não vira número de unidade', () => {
  assert.equal(extrairUnidade('Apto 205 - 51020-000 RECIFE').apto, '205')
  assert.equal(extrairUnidade('Rua das Flores 100\n51020-000 RECIFE PE').apto, null)
})

test('palavras comuns que começam com "ap" ou "casa" não são marcador', () => {
  assert.equal(extrairUnidade('Aparecida 205').apto, null)
  assert.equal(extrairUnidade('Casamento 12').apto, null)
})

test('extrai torre de nome livre, rua e edifício', () => {
  assert.deepEqual(extrairUnidade('Torre Norte apto 12').torres, ['norte'])
  assert.deepEqual(extrairUnidade('Ed. Atlantico').torres, ['atlantico'])
  assert.equal(extrairUnidade('Rua 3 casa 12').torre, '3')
  assert.equal(extrairUnidade('Bloco 01').torre, '1')
})

test('torreBate: nome distintivo vale em qualquer lugar; nome curto só depois de marcador', () => {
  const t = (nome, texto) => torreBate(nome, extrairUnidade(texto), normalizar(texto))
  assert.equal(t('Torre Norte', 'Condominio X\nTorre Norte Apto 12'), true)
  assert.equal(t('Torre Norte', 'Av Norte 100 apto 12'), true) // distintivo: aceita sem marcador
  assert.equal(t('Bloco B', 'Bloco B Apto 205'), true)
  assert.equal(t('Bloco B', 'BL B AP 205'), true)
  assert.equal(t('Bloco B', 'Rua A, 10 B'), false) // "b" solto não é bloco
  assert.equal(t('Torre 2', 'Torre 02'), true)
  assert.equal(t('Rua das Flores', 'Rua das Flores, 100 casa 12'), true)
  assert.equal(t('Torre', 'Torre Norte'), false) // sem parte distintiva
})

test('acha morador pelo nome completo mesmo com ruído do OCR', () => {
  const texto = 'DESTINATARIO\nCARLOS EDUARDO LIMA\nRUA DAS FLORES 100 BL B AP 205\n50000-000 RECIFE PE'
  const { candidatos } = acharMoradores(texto, MORADORES)
  assert.equal(candidatos[0].morador.id, 'u4')
})

test('nome sem acento e sem "da" também casa', () => {
  const { candidatos } = acharMoradores('Maria Aparecida Silva', MORADORES)
  assert.equal(candidatos[0].morador.id, 'u1')
})

test('só o primeiro nome não é suficiente (evita falso positivo)', () => {
  const { candidatos } = acharMoradores('Maria', MORADORES)
  assert.equal(candidatos.length, 0)
})

test('duas Marias: a unidade desempata, mesmo com zeros no cadastro e sem zeros na etiqueta', () => {
  const { candidatos } = acharMoradores('Maria Ferreira Silva Bloco C apto 103', MORADORES)
  assert.equal(candidatos[0].morador.id, 'u6')
})

test('mesmo nome completo em duas unidades: a unidade impressa desempata, com torre de nome livre', () => {
  const moradores = [
    { id: 'x1', nome: 'Paulo Henrique Souza', apartamentoId: 'a1', torre: 'Torre Norte', apto: '0101' },
    { id: 'x2', nome: 'Paulo Henrique Souza', apartamentoId: 'a2', torre: 'Torre Sul', apto: '0202' },
  ]
  const { candidatos } = acharMoradores('DESTINATARIO\nPaulo Henrique Souza\nTorre Sul ap 202', moradores)
  assert.equal(candidatos[0].morador.id, 'x2')
  assert.equal(decidirAutomatico(candidatos).id, 'x2') // apto + torre batem: folga suficiente
})

test('mesmo nome e mesmo número em torres diferentes: a torre ordena, mas só o toque do porteiro decide', () => {
  const moradores = [
    { id: 'x1', nome: 'Paulo Henrique Souza', apartamentoId: 'a1', torre: 'Torre Norte', apto: '0101' },
    { id: 'x2', nome: 'Paulo Henrique Souza', apartamentoId: 'a2', torre: 'Torre Sul', apto: '0101' },
  ]
  const { candidatos } = acharMoradores('DESTINATARIO\nPaulo Henrique Souza\nTorre Sul ap 101', moradores)
  assert.equal(candidatos[0].morador.id, 'x2') // sugerido primeiro
  assert.equal(decidirAutomatico(candidatos), null) // só a torre diferencia (+0,10 < folga 0,15): confirma o porteiro
})

test('morador sem torre (edifício) não quebra', () => {
  const moradores = [{ id: 'y1', nome: 'Paulo Henrique Souza', apartamentoId: 'a1', torre: '', apto: '12' }]
  const { candidatos } = acharMoradores('Paulo Henrique Souza apto 12', moradores)
  assert.equal(candidatos[0].morador.id, 'y1')
})

test('acharUnidade: devolve a unidade única; ambígua ou inexistente fica em branco', () => {
  assert.equal(acharUnidade('Bloco C apto 103', UNIDADES).id, 'a-0103')
  assert.equal(acharUnidade('Torre Norte ap. 0101', UNIDADES).id, 'a-0101')
  assert.equal(acharUnidade('Bloco B ap 101', UNIDADES).id, 'a-b-0101') // o mesmo 101 existe em duas torres: a torre decide
  assert.equal(acharUnidade('apto 101', UNIDADES), null) // sem torre legível e em duas torres: não chuta
  assert.equal(acharUnidade('Bloco C apto 999', UNIDADES), null) // não existe
  assert.equal(acharUnidade('Bloco C apto 205', UNIDADES), null) // existe, mas em outra torre
  assert.equal(acharUnidade('sem unidade nenhuma', UNIDADES), null)
})

test('acharUnidade: edifício sem torre', () => {
  const edificio = [{ id: 'e1', number: '0205', tower: '' }, { id: 'e2', number: '0206', tower: '' }]
  assert.equal(acharUnidade('Apto 205', edificio).id, 'e1')
})

test('recortarDestinatario ignora o que vem antes da palavra', () => {
  assert.equal(recortarDestinatario('REMETENTE\nLoja\nDESTINATARIO\nFulano'), 'DESTINATARIO\nFulano')
  assert.equal(recortarDestinatario('sem a palavra'), 'sem a palavra')
})

test('decidirAutomatico só escolhe com folga', () => {
  assert.equal(decidirAutomatico([]), null)
  assert.equal(decidirAutomatico([{ morador: { id: 1 }, score: 0.9 }]).id, 1)
  assert.equal(decidirAutomatico([{ morador: { id: 1 }, score: 0.9 }, { morador: { id: 2 }, score: 0.85 }]), null)
  assert.equal(decidirAutomatico([{ morador: { id: 1 }, score: 0.9 }, { morador: { id: 2 }, score: 0.6 }]).id, 1)
})
