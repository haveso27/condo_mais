// Prepara a foto do celular para a leitura.
// Foto de celular tem 3000-4000 px e vem com a orientação gravada no EXIF: reduzimos para
// ~2000 px (muito mais rápido, e suficiente) e esticamos o contraste (etiqueta cinza/sombra).
export async function prepararImagem(arquivo, ladoMax = 2000) {
  // 'from-image' respeita a rotação gravada pelo celular (senão a foto pode vir deitada).
  const bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  const escala = Math.min(1, ladoMax / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * escala)
  canvas.height = Math.round(bmp.height * escala)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close?.()

  // Tons de cinza + "esticar" o histograma entre os percentis 1% e 99%.
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const px = img.data
  const hist = new Uint32Array(256)
  for (let i = 0; i < px.length; i += 4) {
    const g = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000
    px[i] = px[i + 1] = px[i + 2] = g
    hist[g | 0]++
  }
  const total = canvas.width * canvas.height
  let acc = 0, lo = 0, hi = 255
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.01) { hi = v; break } }
  const faixa = Math.max(1, hi - lo)
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / faixa))
    px[i] = px[i + 1] = px[i + 2] = v
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}
