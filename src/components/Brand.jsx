import { Link } from 'react-router-dom'

// Com `to`, a logo vira link para o início da área (administração, portaria, morador ou plataforma)
export default function Brand({ inverse = false, compact = false, to, onClick }) {
  const className = `brand ${inverse ? 'brand--inverse' : ''} ${compact ? 'brand--compact' : ''}`
  const images = (
    <>
      <img className="brand__image brand__image--full" src={inverse ? '/logo-principal-branca.png' : '/logo-principal.png'} alt="Condo+" />
      {inverse && <img className="brand__image brand__image--symbol" src="/logo-simbolo-branco.png" alt="" aria-hidden="true" />}
    </>
  )
  if (to) return <Link to={to} className={`${className} brand--link`} aria-label="Condo+, ir para o início" title="Ir para o início" onClick={onClick}>{images}</Link>
  return <div className={className}>{images}</div>
}
