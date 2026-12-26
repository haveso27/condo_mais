// Moradores fictícios no formato que a tela recebe de GET /portaria/encomendas/destinatarios (ver destinatariosApi.js).
// Nomes de torre livres e números de unidade como o Setup Wizard gera: andar + separador + sequência, com zeros.
export const MORADORES = [
  { id: 'u1', nome: 'Maria Aparecida da Silva', apartamentoId: 'a-0101', torre: 'Torre Norte', apto: '0101' },
  { id: 'u2', nome: 'João Pedro Santos', apartamentoId: 'a-0101', torre: 'Torre Norte', apto: '0101' },
  { id: 'u3', nome: 'Ana Beatriz Oliveira', apartamentoId: 'a-0302', torre: 'Torre Norte', apto: '0302' },
  { id: 'u4', nome: 'Carlos Eduardo Lima', apartamentoId: 'a-0205', torre: 'Bloco B', apto: '0205' },
  { id: 'u5', nome: 'Fernanda Souza Albuquerque', apartamentoId: 'a-0402', torre: 'Bloco B', apto: '0402' },
  { id: 'u6', nome: 'Maria José Ferreira', apartamentoId: 'a-0103', torre: 'Bloco C', apto: '0103' },
]

// Unidades como as telas as têm (cadastrosApi.toUnit): number e tower exatamente como estão no cadastro
export const UNIDADES = [
  { id: 'a-0101', number: '0101', tower: 'Torre Norte' },
  { id: 'a-0302', number: '0302', tower: 'Torre Norte' },
  { id: 'a-0205', number: '0205', tower: 'Bloco B' },
  { id: 'a-0402', number: '0402', tower: 'Bloco B' },
  { id: 'a-0103', number: '0103', tower: 'Bloco C' },
  { id: 'a-b-0101', number: '0101', tower: 'Bloco B' },
]
