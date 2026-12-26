# Leitura de etiqueta de encomenda (front): guia passo a passo

Guia para aprender fazendo. O backend (a lista de moradores e o `moradorId`) está em `docs/FEATURE-leitura-etiqueta.md` do repositório `condomais-backend`.

## 1. O que o usuário vê

Na portaria, em **Encomendas > + Registrar encomenda**, aparece o botão **Escanear etiqueta**. O porteiro tira **uma foto**. Em alguns segundos:

- o **código de rastreio** e a transportadora entram no campo "Código / identificação";
- se o **nome do destinatário** bate com um morador com clareza, **torre e apartamento** são preenchidos;
- se há dúvida (dois "Maria Silva"), aparece **"Quem é o destinatário?"** com botões, e nada é escolhido sozinho;
- o que a máquina preencheu fica **marcado** ("Lido da etiqueta"); a marca some quando o porteiro edita o campo;
- **nada é registrado sozinho**: o porteiro confere e clica em **Registrar**.

Se qualquer coisa falhar (foto ruim, sem suporte no aparelho), o formulário manual continua exatamente como era.

## 2. Como funciona (uma foto, duas leituras)

```
foto -> imagem.js (reduz para ~2000 px e dá contraste)
     -> leitor.js    (ZXing: QR, Data Matrix, Code 128...)  -> código / rastreio
     -> ocr.js       (Tesseract no navegador)               -> texto impresso
     -> consolidar.js: junta os dois e decide o que preencher
```

As duas leituras rodam **ao mesmo tempo** (o OCR fica em outra thread). Pasta: `src/features/portaria/etiqueta/`.

| Arquivo | Função |
|---|---|
| `parseCodigo.js` | interpreta o texto do código: Correios (`AA123456789BR`), Mercado Livre, Shopee |
| `acharMorador.js` | casa o texto com os moradores: nome é o critério principal; unidade e torre só desempatam |
| `consolidar.js` | decide o que preencher; torre e unidade saem do **cadastro**, nunca do texto impresso |
| `formulario.js` | aplica a leitura ao formulário e controla as marcas "Lido da etiqueta" |
| `imagem.js`, `leitor.js`, `ocr.js`, `processarEtiqueta.js` | foto, ZXing, Tesseract e a orquestração |

Fora da pasta: `src/components/EtiquetaScanner.jsx` (a interface), `src/services/destinatariosApi.js` (busca os moradores) e a integração em `src/pages/desktop/EntityPage.jsx`.

### Regras de decisão (`acharMorador.js`)

1. Procura só no trecho **depois da palavra "destinatário"** (o remetente pode ter nome igual ao de um morador).
2. Exige **pelo menos 2 palavras do nome** batendo: "Maria" sozinha dá falso positivo.
3. A pontuação é a fração do nome encontrada, **mais** 0,15 se o apartamento bate e 0,10 se a torre bate (sem teto: o mesmo nome em duas unidades só se desempata pela unidade impressa).
4. `decidirAutomatico` só escolhe sozinho quando o primeiro está **0,15 acima** do segundo. Caso contrário, o porteiro escolhe.
5. Números de unidade são comparados sem zeros e separadores: `0205`, `205` e `2-05` são a mesma unidade; `0-05` e `5` também.

## 3. Decisões que valem saber

- **Fase 1 não muda o modelo de dados.** O rastreio entra no campo que já existe (`codigo_identificacao`). A Fase 2 (colunas próprias, 409 em duplicidade) está descrita no fim, não implementada.
- **LGPD:** a foto fica só na memória do aparelho e é descartada; o texto do OCR não vai à API, ao console nem ao Diagnóstico. A lista de moradores vem do servidor já limitada ao condomínio do token e sem CPF, e-mail ou telefone.
- **OCR hospedado no próprio site** (`public/ocr`, ~9 MB: `worker.min.js`, `core/*.wasm.js`, `lang/por.traineddata.gz`): nenhuma requisição externa durante a leitura, e funciona com internet ruim. `VITE_OCR_BASE` só é necessário para servir esses arquivos de outro lugar.
- **`tesseract.js-core` fixo em 5.1.1**, a versão que o `tesseract.js` 5.1.1 usa. Versões diferentes quebram o worker.
- **Code splitting:** o scanner é `React.lazy`, e ZXing/Tesseract entram em chunks separados (`processarEtiqueta`, `ocr`). A administração e o morador não baixam nada disso; para a portaria, os arquivos do OCR só são buscados quando o leitor aparece.
- **`moradorId`:** quando o destinatário foi reconhecido, `registrarEncomenda` envia o id dele, **só se a unidade do formulário ainda for a dele**. Se o porteiro trocou a unidade, o morador lido é esquecido.
- **Foto nova não herda a anterior:** os campos que a leitura anterior preencheu (e ninguém editou) são limpos antes de aplicar a nova.

## 4. Como rodar e testar

```powershell
pnpm install
pnpm test        # node --test tests/*.test.js
pnpm build
```

Testes novos: `etiquetaParseCodigo`, `etiquetaAcharMorador`, `etiquetaConsolidar`, `etiquetaFormulario`, `destinatariosApi`, `encomendasApi` (moradorId) e `etiquetaScanner.behavior`. A leitura real (câmera, ZXing, Tesseract) **não** roda no Node: lá ela é trocada por uma resposta pronta, então o desempenho em etiqueta real só se vê no navegador.

Para ver funcionando: suba o backend (perfil `local`), crie `.env.local` com `VITE_API_URL=http://localhost:8080` (como em `.env.example`), `pnpm dev`, entre com uma conta PORTARIA e abra Encomendas > Registrar encomenda. No celular, a câmera exige HTTPS (a Vercel serve) ou `localhost`.

## 5. Se algo der errado

| Sintoma | Causa provável |
|---|---|
| "Não consegui ler a etiqueta" | foto muito escura, tremida ou sem suporte do aparelho; tente de novo mais de perto |
| Demora na primeira foto | o modelo de OCR (~9 MB) ainda carregando; as seguintes são mais rápidas |
| Código lido, destinatário não | nome impresso diferente do cadastro; use "Quem é o destinatário?" ou digite |
| Erro de worker no console | `tesseract.js-core` fora da versão 5.1.1 ou `public/ocr` incompleta |

## 6. Medir o ganho de tempo

Cronometre **10 registros manuais** e **10 com foto**, na mesma portaria, mesmos porteiros, mesmas etiquetas. Anote do toque em "+ Registrar encomenda" até "Registrar" e compare a mediana. Anote também quantas vezes a leitura errou código, torre ou unidade e o porteiro precisou corrigir: o ganho só vale se os erros ficarem raros.

## 7. Fase 2 (não implementada)

- Colunas `codigo_rastreio` e `transportadora` no backend, com SQL em `docs/sql/`.
- **409** quando o mesmo rastreio já estiver aguardando retirada no condomínio (evita registrar duas vezes a mesma encomenda).
- Com isso, `codigo_identificacao` volta a ser só o código de retirada e o front passa a enviar o rastreio no campo próprio.
