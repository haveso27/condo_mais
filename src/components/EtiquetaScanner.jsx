import { Camera } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { carregarDestinatarios } from '../services/destinatariosApi'

// Leitura da etiqueta por UMA foto. Carregado sob demanda (React.lazy): quem não registra encomenda
// nunca baixa ZXing, Tesseract nem o modelo de português (~9 MB).
//
// LGPD: a foto fica só na memória do aparelho, é descartada ao fim da leitura e nunca é enviada nem guardada;
// o texto do OCR também não sai daqui (não vai à API nem ao console, e nem aparece no diagnóstico).
//
// Este componente só LÊ e sugere. Quem preenche o formulário é a tela (onResult / onPick), e nada é registrado sozinho.
const MAX_CANDIDATOS = 4

const rotuloMorador = (morador) => [morador.nome, [morador.torre, morador.apto].filter(Boolean).join(' ')].filter(Boolean).join(' · ')

// processar: só para testes (troca a leitura real por uma resposta pronta)
export default function EtiquetaScanner({ units, recipient, onResult, onPick, onRejectRecipient, processar }) {
  const input = useRef(null)
  const montado = useRef(true)
  const moradores = useRef(null) // promessa dos destinatários do condomínio (uma busca por abertura)
  const [estado, setEstado] = useState('parado') // parado | lendo | falhou
  const [leitura, setLeitura] = useState(null)
  const [descartados, setDescartados] = useState([])
  const [avisoMoradores, setAvisoMoradores] = useState('')

  useEffect(() => {
    montado.current = true
    // Aquece o OCR (carrega o modelo) e busca os moradores enquanto a pessoa ainda pega o celular
    import('../features/portaria/etiqueta/ocr.js').then((ocr) => ocr.aquecerOcr()).catch(() => {})
    moradores.current = carregarDestinatarios().catch(() => {
      if (montado.current) setAvisoMoradores('Não consegui carregar os moradores: o código ainda é lido, mas o destinatário deve ser informado à mão.')
      return []
    })
    return () => { montado.current = false }
  }, [])

  async function aoEscolherFoto(event) {
    const arquivo = event.target.files?.[0]
    event.target.value = '' // permite escolher a mesma foto de novo
    if (!arquivo) return
    setEstado('lendo')
    setDescartados([])
    try {
      const [leitor, lista] = await Promise.all([processar ? { processarEtiqueta: processar } : import('../features/portaria/etiqueta/processarEtiqueta.js'), moradores.current])
      const resultado = await leitor.processarEtiqueta(arquivo, { moradores: lista, unidades: units || [] })
      if (!montado.current) return
      setLeitura({
        candidatos: resultado.candidatos,
        rastreio: resultado.valores.rastreio,
        transportadora: resultado.valores.transportadora,
        unidade: Boolean(resultado.valores.apto),
        origemRastreio: resultado.origemRastreio,
        formato: resultado.codigo?.formato || '',
        erroOcr: resultado.erroOcr,
        tempos: resultado.tempos,
      })
      setEstado('parado')
      onResult(resultado)
    } catch {
      // Qualquer falha cai no formulário manual, que continua funcionando
      if (montado.current) { setLeitura(null); setEstado('falhou') }
    }
  }

  const lendo = estado === 'lendo'
  const candidatos = (leitura?.candidatos || []).map((candidato) => candidato.morador).filter((morador) => !descartados.includes(morador.id)).slice(0, MAX_CANDIDATOS)
  const perguntar = leitura && !recipient && candidatos.length > 0
  const nadaLido = leitura && !leitura.rastreio && !leitura.unidade && !leitura.candidatos.length

  return (
    <section className="etiqueta" aria-label="Leitura da etiqueta">
      <div className="etiqueta__topo">
        <button type="button" className="secondary-button etiqueta__botao" onClick={() => input.current?.click()} disabled={lendo}>
          <Camera size={18} aria-hidden="true" /> {lendo ? 'Lendo etiqueta...' : leitura ? 'Escanear outra etiqueta' : 'Escanear etiqueta'}
        </button>
        <p className="etiqueta__ajuda">Tire uma foto da etiqueta. Os campos lidos ficam marcados e podem ser corrigidos antes de registrar.</p>
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={aoEscolherFoto} />

      <div className="etiqueta__resultado" role="status" aria-live="polite">
        {lendo && <p className="etiqueta__linha">Procurando o código e o destinatário. Isso leva alguns segundos.</p>}
        {estado === 'falhou' && <p className="etiqueta__aviso">Não consegui ler a etiqueta. Preencha os campos manualmente ou tente outra foto.</p>}
        {avisoMoradores && <p className="etiqueta__aviso">{avisoMoradores}</p>}
        {nadaLido && <p className="etiqueta__aviso">Não consegui identificar dados nesta foto. Tente de novo mais de perto, com boa luz, ou preencha manualmente.</p>}
        {leitura && !nadaLido && !lendo && (
          <>
            {recipient
              ? <p className="etiqueta__linha etiqueta__destinatario"><span>Destinatário: <strong>{recipient.nome}</strong></span><button type="button" className="text-link" onClick={() => { setDescartados((atuais) => [...atuais, recipient.id]); onRejectRecipient() }}>Não é essa pessoa</button></p>
              : !perguntar && <p className="etiqueta__linha">Não reconheci o destinatário. Confira a unidade e informe quem recebe.</p>}
            {perguntar && (
              <div className="etiqueta__pergunta" role="group" aria-label="Quem é o destinatário?">
                <p className="etiqueta__linha"><strong>Quem é o destinatário?</strong></p>
                <div className="etiqueta__candidatos">
                  {candidatos.map((morador) => <button type="button" key={morador.id} className="etiqueta__candidato" onClick={() => onPick(morador)}>{rotuloMorador(morador)}</button>)}
                </div>
              </div>
            )}
            {!leitura.rastreio && <p className="etiqueta__aviso">Não consegui ler o código de rastreio. Digite-o no campo abaixo ou tente outra foto.</p>}
            {leitura.transportadora && <p className="etiqueta__linha">Transportadora: <strong>{leitura.transportadora}</strong></p>}
          </>
        )}
      </div>

      {leitura && (
        <details className="etiqueta__diagnostico">
          <summary>Diagnóstico</summary>
          <ul>
            <li>Código: {leitura.rastreio ? (leitura.origemRastreio === 'texto' ? 'lido do texto impresso' : `lido pelo leitor (${leitura.formato || 'código'})`) : 'não encontrado'}</li>
            <li>Candidatos a destinatário: {leitura.candidatos.length}</li>
            <li>Tempo: preparo {leitura.tempos.preparoMs} ms, leitura {leitura.tempos.leituraMs} ms</li>
            {leitura.erroOcr && <li>O reconhecimento de texto falhou; só o código foi usado.</li>}
          </ul>
        </details>
      )}
    </section>
  )
}
