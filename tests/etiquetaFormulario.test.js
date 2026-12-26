import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplicarLeitura, aplicarMorador, editarCampo, esquecerDestinatario } from '../src/features/portaria/etiqueta/formulario.js'
import { UNIDADES } from './etiquetaMoradores.js'

const carlos = { id: 'u4', nome: 'Carlos Eduardo Lima', apartamentoId: 'a-0205', torre: 'Bloco B', apto: '0205' }
const leituraCompleta = { valores: { rastreio: 'PH297898709BR', transportadora: 'Correios', torre: 'Bloco B', apto: '0205', moradorId: 'u4' }, morador: carlos }
const soCodigo = { valores: { rastreio: 'BR2', transportadora: '', torre: '', apto: '', moradorId: '' }, morador: null }

test('leitura completa preenche código, torre e unidade, marca os três e guarda o destinatário', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  assert.deepEqual(form, { code: 'PH297898709BR', tower: 'Bloco B', unit: '0205', noRecipient: false, recipient: { id: 'u4', apartamentoId: 'a-0205', nome: 'Carlos Eduardo Lima' } })
  assert.deepEqual(marcas, ['code', 'tower', 'unit'])
})

test('só o código lido: não toca em torre e unidade', () => {
  const { form, marcas } = aplicarLeitura({ tower: 'Torre Norte' }, soCodigo)
  assert.deepEqual(form, { tower: 'Torre Norte', code: 'BR2' })
  assert.deepEqual(marcas, ['code'])
})

test('condomínio sem torres: a unidade é marcada e a torre fica vazia, sem marca', () => {
  const { form, marcas } = aplicarLeitura({}, { valores: { rastreio: '', torre: '', apto: '0304' }, morador: null })
  assert.equal(form.tower, '')
  assert.equal(form.unit, '0304')
  assert.deepEqual(marcas, ['unit'])
})

test('foto nova não herda o que a anterior preencheu', () => {
  const primeira = aplicarLeitura({}, leituraCompleta)
  const segunda = aplicarLeitura(primeira.form, soCodigo, primeira.marcas)
  assert.deepEqual(segunda.form, { noRecipient: false, code: 'BR2', tower: '', unit: '' })
  assert.deepEqual(segunda.marcas, ['code'])
  assert.equal('recipient' in segunda.form, false)
})

test('o que a portaria digitou depois da leitura é mantido na foto seguinte', () => {
  const primeira = aplicarLeitura({}, leituraCompleta)
  const editado = editarCampo(primeira.form, primeira.marcas, 'code', 'MEU-CODIGO', UNIDADES)
  const segunda = aplicarLeitura(editado.form, { valores: { rastreio: '', torre: '', apto: '' }, morador: null }, editado.marcas)
  assert.equal(segunda.form.code, 'MEU-CODIGO') // não estava marcado: era da pessoa
  assert.equal(segunda.form.unit, '') // estava marcado: era da máquina
})

test('editar um campo tira a marca dele; trocar a torre limpa a unidade e a marca dela', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  const a = editarCampo(form, marcas, 'code', 'XYZ', UNIDADES)
  assert.deepEqual(a.marcas, ['tower', 'unit'])
  const b = editarCampo(a.form, a.marcas, 'tower', 'Torre Norte', UNIDADES)
  assert.equal(b.form.unit, '')
  assert.deepEqual(b.marcas, [])
})

test('mudar a unidade esquece o destinatário lido; confirmar a mesma unidade o mantém', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  const mesma = editarCampo(form, marcas, 'unit', '0205', UNIDADES)
  assert.equal(mesma.form.recipient.id, 'u4')
  const outra = editarCampo(form, marcas, 'unit', '0402', UNIDADES)
  assert.equal('recipient' in outra.form, false)
})

test('marcar "sem destinatário" esquece o destinatário lido', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  assert.equal('recipient' in editarCampo(form, marcas, 'noRecipient', true, UNIDADES).form, false)
})

test('escolher um candidato preenche torre e unidade dele e mantém a marca do código', () => {
  const lido = aplicarLeitura({}, soCodigo)
  const { form, marcas } = aplicarMorador(lido.form, carlos, lido.marcas)
  assert.deepEqual(form, { code: 'BR2', noRecipient: false, tower: 'Bloco B', unit: '0205', recipient: { id: 'u4', apartamentoId: 'a-0205', nome: 'Carlos Eduardo Lima' } })
  assert.deepEqual(marcas, ['code', 'tower', 'unit'])
})

test('escolher outro candidato troca o anterior sem sobrar torre/unidade antigas', () => {
  const outro = { id: 'u5', nome: 'Fernanda Souza Albuquerque', apartamentoId: 'a-0402', torre: '', apto: '0402' }
  const primeiro = aplicarMorador({ code: 'BR2' }, carlos, ['code'])
  const segundo = aplicarMorador(primeiro.form, outro, primeiro.marcas)
  assert.equal(segundo.form.tower, '')
  assert.equal(segundo.form.unit, '0402')
  assert.equal(segundo.form.recipient.id, 'u5')
  assert.deepEqual(segundo.marcas, ['code', 'unit'])
})

test('"não é essa pessoa" limpa destinatário, torre e unidade lidos e mantém o código', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  const r = esquecerDestinatario(form, marcas)
  assert.equal(r.form.code, 'PH297898709BR')
  assert.equal(r.form.unit, '')
  assert.equal(r.form.tower, '')
  assert.equal('recipient' in r.form, false)
  assert.deepEqual(r.marcas, ['code'])
})

test('"não é essa pessoa" não apaga torre/unidade que a portaria já tinha editado', () => {
  const { form, marcas } = aplicarLeitura({}, leituraCompleta)
  const editado = editarCampo(form, marcas, 'unit', '0402', UNIDADES)
  const r = esquecerDestinatario(editado.form, editado.marcas)
  assert.equal(r.form.unit, '0402')
})
