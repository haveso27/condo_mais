import { ApiError, apiPost } from './api.js'

// Assistente virtual do morador (POST /assistente/mensagens). A API não guarda a conversa: o histórico
// vive no componente e vai inteiro a cada pergunta (o servidor só usa as mensagens mais recentes).
export const MAX_CARACTERES = 2000

// O serviço do assistente (e a própria API) dorme no plano gratuito do Render e leva até um minuto para
// acordar. Enquanto isso, as respostas 502/503/504 e a falta de conexão são passageiras: a pergunta é
// repetida a cada INTERVALO_MS até completar ESPERA_MAXIMA_MS, e só então o erro aparece para o morador.
export const ESPERA_MAXIMA_MS = 90_000
export const INTERVALO_MS = 5_000
const INDISPONIVEL = 'O assistente está indisponível no momento. Tente novamente mais tarde.'
const passageiro = (error) => error instanceof ApiError && [0, 502, 503, 504].includes(error.status)
const dormir = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

// { role: 'user' | 'assistant', text } -> MensagemAssistenteDTO { papel, texto }
export function toMensagens(historico) {
  return historico.map(({ role, text }) => ({ papel: role === 'user' ? 'USUARIO' : 'ASSISTENTE', texto: text }))
}

export async function perguntarAoAssistente(historico, {
  fetchImpl, esperaMaxima = ESPERA_MAXIMA_MS, intervalo = INTERVALO_MS, agora = Date.now, esperar = dormir, onNovaTentativa,
} = {}) {
  const inicio = agora()
  for (let tentativa = 1; ; tentativa += 1) {
    try {
      const { resposta } = await apiPost('/assistente/mensagens', { mensagens: toMensagens(historico) }, { fetchImpl })
      return resposta
    } catch (error) {
      // 403, 400, 429 e afins não melhoram esperando: chegam na hora, com a mensagem do servidor
      if (!passageiro(error)) throw error
      // Sem tempo para mais uma tentativa: aí sim o morador vê o erro
      if (agora() - inicio + intervalo > esperaMaxima) {
        throw error.status === 0 ? error : new ApiError(error.status, INDISPONIVEL)
      }
      onNovaTentativa?.(tentativa + 1)
      await esperar(intervalo)
    }
  }
}
