// Liga o resultado da leitura ao formulário "Registrar encomenda". Funções puras: recebem o formulário e as
// marcas atuais e devolvem os novos, para a tela só guardar o estado.
//
// `marcas` é a lista de campos do formulário preenchidos pela máquina ('code', 'tower', 'unit'); a tela mostra
// "Lido da etiqueta" neles. A marca some assim que a pessoa edita o campo (editarCampo), porque deixou de ser
// um valor da máquina.
import { findPackageUnit } from '../../../services/encomendasApi.js'
import { valoresDoMorador } from './consolidar.js'

export { valoresDoMorador }

const CAMPOS_DA_LEITURA = ['code', 'tower', 'unit']

const destinatario = (morador) => ({ id: morador.id, apartamentoId: morador.apartamentoId, nome: morador.nome })

// Apaga o que uma leitura anterior preencheu e ninguém editou depois: uma etiqueta nova não pode herdar
// o código ou a unidade da anterior (sem marca, pareceria algo digitado pela portaria).
function limparAnteriores(form, anteriores) {
  const next = { ...form }
  for (const key of anteriores) if (CAMPOS_DA_LEITURA.includes(key)) next[key] = ''
  delete next.recipient
  return next
}

// Primeira foto, ou uma foto nova: preenche código, torre e unidade (e guarda o destinatário quando foi
// reconhecido com segurança). `leitura` é o resultado de processarEtiqueta/consolidar.
export function aplicarLeitura(form, leitura, anteriores = []) {
  const { valores, morador } = leitura
  const next = limparAnteriores(form, anteriores)
  const marcas = []
  if (valores.rastreio) { next.code = valores.rastreio; marcas.push('code') }
  if (valores.apto) {
    next.noRecipient = false // achou unidade: a encomenda tem destinatário
    next.tower = valores.torre
    next.unit = valores.apto
    if (valores.torre) marcas.push('tower')
    marcas.push('unit')
  }
  if (morador) next.recipient = destinatario(morador)
  return { form: next, marcas }
}

// O porteiro tocou num candidato de "Quem é o destinatário?": preenche torre e unidade dele, mantendo o código lido.
export function aplicarMorador(form, morador, anteriores = []) {
  const next = limparAnteriores(form, anteriores.filter((key) => key !== 'code'))
  const { torre, apto } = valoresDoMorador(morador)
  next.noRecipient = false
  next.tower = torre
  next.unit = apto
  next.recipient = destinatario(morador)
  const marcas = anteriores.includes('code') ? ['code'] : []
  if (torre) marcas.push('tower')
  marcas.push('unit')
  return { form: next, marcas }
}

// "Não é essa pessoa": esquece o destinatário e a unidade que vieram dele, sem tocar no código.
export function esquecerDestinatario(form, marcas) {
  const next = { ...form }
  delete next.recipient
  const mantidas = marcas.filter((key) => key === 'code')
  for (const key of ['tower', 'unit']) if (marcas.includes(key)) next[key] = ''
  return { form: next, marcas: mantidas }
}

// Qualquer edição manual: grava o valor, tira a marca do campo e só mantém o destinatário lido se a unidade
// do formulário ainda for a dele. Trocar a torre limpa a unidade, como o formulário já fazia.
export function editarCampo(form, marcas, key, value, units = []) {
  const next = { ...form, [key]: value }
  let restantes = marcas.filter((marca) => marca !== key)
  if (key === 'tower') {
    next.unit = ''
    restantes = restantes.filter((marca) => marca !== 'unit')
  }
  if (next.recipient && (next.noRecipient || findPackageUnit(units, next)?.id !== next.recipient.apartamentoId)) delete next.recipient
  return { form: next, marcas: restantes }
}
