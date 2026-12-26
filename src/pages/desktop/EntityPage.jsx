import { ChevronRight, Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Facade, { FacadeLegend } from '../../components/Facade'
import TicketSteps from '../../components/TicketSteps'
import UnitActivity from '../../components/UnitActivity'
import { buildFacade, facadeSummary, unitActivity, unitKey } from '../../features/facade/facadeData'
import RecordDetails from '../../components/RecordDetails'
import ConfirmDialog from '../../components/ConfirmDialog'
import DynamicForm from '../../components/DynamicForm'
import EmptyState from '../../components/EmptyState'
import Modal from '../../components/Modal'
import StatusBadge from '../../components/StatusBadge'
import { entityConfigs } from '../../config/entityConfigs'
import { useAppData } from '../../context/AppDataContext'
import DesktopLayout from '../../layouts/DesktopLayout'
import { avisosService } from '../../services/avisosService'
import { equipeService, moradoresService, unidadesService } from '../../services/cadastrosService'
import { chamadosService } from '../../services/chamadosService'
import { encomendasService } from '../../services/encomendasService'
import { prestadoresService } from '../../services/prestadoresService'
import { reservasService } from '../../services/reservasService'
import { basicValidation, noticePeriodError, unitDuplicate, unitEditPatch, unitStatusField, matchesQuery, statusLabel, todayIso } from '../../services/serviceUtils'
import { visitPeriodError, visitantesService, visitorEntryError } from '../../services/visitantesService'
import { findPackageUnit } from '../../services/encomendasApi'
import { aplicarLeitura, aplicarMorador, editarCampo, esquecerDestinatario } from '../../features/portaria/etiqueta/formulario'
// Leitura da etiqueta: só a portaria usa; ZXing, Tesseract e o modelo (~9 MB) só são baixados quando o leitor aparece
const EtiquetaScanner = lazy(() => import('../../components/EtiquetaScanner'))
import { towerDeletionMessage } from '../../services/cadastrosApi'
import { TICKET_COMMON_AREA, ticketNextStatuses, ticketUnitLabel } from '../../services/chamadosApi'
import { noticeMentions, ticketOption } from '../../services/comunicadosApi'
import { areaBody, areaNameTaken, areasService } from '../../services/areasComunsApi'

import { confirmationMessage, emptyMessage } from '../../config/uiPresentation'
import { towers, priorities } from '../../config/catalogs'

const services = { visitors: visitantesService, providers: prestadoresService, packages: encomendasService, reservations: reservasService, notices: avisosService, tickets: chamadosService, residents: moradoresService, staff: equipeService, units: unidadesService, areas: areasService }

const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(value || ''))

function present(value) {
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'Nenhum vínculo'
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  return value || '—'
}

function cellValue(record, key, secondKey) {
  if (key === 'relation') return { first: record.relation === 'PROPRIETARIO' ? 'Proprietário' : 'Inquilino', second: '' }
  if (key === 'role') return { first: statusLabel(record.role) || '—', second: record.pendingFirstAccess ? 'Primeiro acesso pendente' : '' }
  const first = present(record[key])
  const second = secondKey ? present(record[secondKey]) : ''
  return { first, second: second === '—' ? '' : second }
}

// Dica do texto do comunicado: como mencionar e, enquanto digita, a que chamado cada @código se refere
function mentionHint(content, tickets = []) {
  const found = noticeMentions(content, tickets).map(({ code, title }) => `@${code.slice(1)} = ${title || 'chamado não encontrado'}`)
  return `Você pode mencionar um chamado digitando @ e o código dele (ex.: @3F2A1C9E).${found.length ? ` Menções: ${found.join('; ')}.` : ''}`
}

// Retirada de encomenda: o nome de quem retira sempre; sem destinatário, o código que a pessoa apresentou e o
// apartamento informado por ela (o backend confere o código e recusa se não bater)
function PickupFields({ record, values, towers, units, onChange }) {
  const unitOptions = (units || []).filter((unit) => (unit.tower || '') === (values.tower || '')).map((unit) => unit.number).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
  const fields = [{ key: 'name', label: 'Nome de quem está retirando', required: true }]
  if (record?.noRecipient) {
    fields.push({ key: 'code', label: 'Código apresentado pela pessoa', required: true, placeholder: 'Confira também com a etiqueta da embalagem' })
    if (towers.length) fields.push({ key: 'tower', label: 'Torre / Bloco informado', type: 'select', options: towers, required: true })
    fields.push({ key: 'unit', label: 'Apartamento informado', type: 'search', options: unitOptions, required: true, placeholder: 'Digite para buscar a unidade' })
  }
  return <div className="confirm-extra"><DynamicForm fields={fields} values={values} onChange={onChange} columns={false} /></div>
}

function validate(fields, values) {
  const missing = fields.find((field) => field.required && !String(values[field.key] ?? '').trim())
  if (missing) return `Preencha o campo “${missing.label}”.`
  if (values.destination === 'Torre/Bloco específico' && !values.tower) return 'Selecione a Torre / Bloco.'
  return visitPeriodError(values)
}

export default function EntityPage(props) {
  return <EntityModule key={`${props.role}-${props.type}`} {...props} />
}

function EntityModule({ role, type }) {
  const config = entityConfigs[type]
  const { data, actions, remote } = useAppData()
  const records = data[config.collection]
  const service = services[config.collection]
  // Coleção vinda da API (Unidades e Moradores): leitura e comandos passam pelo servidor
  const remoteState = remote?.[config.collection]
  const remoteMode = Boolean(remoteState && remoteState.status !== 'idle')
  const towerNames = remoteMode ? (data.towers || []).map((tower) => tower.name) : towers.slice(0, 3)
  const [busy, setBusy] = useState(false)
  const [towerForm, setTowerForm] = useState(null)
  const [towerDelete, setTowerDelete] = useState(null)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(0)
  const [filters, setFilters] = useState({ tower: '', unit: '', priority: '', category: '', date: '', user: '', operation: '', doorman: '' })
  const [open, setOpen] = useState(false)
  const [details, setDetails] = useState(null)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({})
  // Campos do formulário de encomenda preenchidos pela leitura da etiqueta (mostram "Lido da etiqueta" até alguém editar)
  const [autoMarks, setAutoMarks] = useState([])
  const formRef = useRef(form)
  formRef.current = form
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [pendingAction, setPendingAction] = useState(null)
  const [comment, setComment] = useState('')
  const [solution, setSolution] = useState('')
  const [pickup, setPickup] = useState({})
  const [pickupError, setPickupError] = useState('')
  // Unidades: a fachada é a visão padrão; a lista continua a um clique
  const [unitView, setUnitView] = useState('fachada')
  const location = useLocation()
  const navigate = useNavigate()
  const handledNavigation = useRef('')
  const remotePackages = remoteMode && config.collection === 'packages'
  const remoteNotices = remoteMode && config.collection === 'notices'
  const remoteReservations = remoteMode && config.collection === 'reservations'
  const remoteTickets = remoteMode && config.collection === 'tickets'
  const remoteVisitors = remoteMode && config.collection === 'visitors'
  const areasPage = config.collection === 'areas'
  const staffPage = config.collection === 'staff'
  const ticketCategoryNames = (data.ticketCategories || []).map((category) => category.name)
  // Opções de torre vêm do banco; vínculos da unidade são geridos pelo cadastro de moradores.
  // Encomenda: a unidade é escolhida entre as da torre selecionada; condomínio sem torres não pede torre.
  const packageUnitOptions = remotePackages || remoteVisitors || staffPage
    ? (data.units || []).filter((unit) => (unit.tower || '') === (form.tower || '')).map((unit) => unit.number).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    : []
  // Síndico que também mora no condomínio: unidade e vínculo no cadastro dele (dá acesso à visão de morador)
  const residentAdminFields = [
    { key: 'livesHere', label: 'Mora no condomínio (também usa a visão de morador)', type: 'checkbox' },
    ...(form.livesHere ? [
      ...(towerNames.length ? [{ key: 'tower', label: 'Torre / Bloco onde mora', type: 'select', options: towerNames, required: true }] : []),
      { key: 'unit', label: 'Apartamento onde mora', type: 'search', options: packageUnitOptions, required: true, placeholder: 'Digite para buscar a unidade' },
      { key: 'relation', label: 'Vínculo com a unidade', type: 'select', options: ['PROPRIETARIO', 'INQUILINO'], required: true },
    ] : []),
  ]
  const baseFields = remoteMode
    ? config.fields
      .filter((field) => !(config.collection === 'units' && ['owner', 'resident'].includes(field.key)))
      .filter((field) => !((remotePackages || remoteVisitors) && field.key === 'tower' && !towerNames.length))
      // Visita: o morador responsável é definido pelo servidor (a portaria não lista moradores)
      .filter((field) => !(remoteVisitors && field.key === 'resident'))
      // Comunicado: publicado na hora (sem data inicial); sem torres, vai sempre para o condomínio todo
      .filter((field) => !(remoteNotices && (field.key === 'startDate' || (!towerNames.length && ['destination', 'tower'].includes(field.key)))))
      // Chamado: o backend não guarda observação; o local é uma unidade ou a área comum
      .filter((field) => !(remoteTickets && field.key === 'notes'))
      .map((field) => {
        if (remoteTickets && field.key === 'category') return { ...field, label: 'Categoria (sem escolha, vai para Outros)', required: false, options: ticketCategoryNames }
        if (remoteTickets && field.key === 'location') return { ...field, label: 'Local / unidade', type: 'select', options: [TICKET_COMMON_AREA, ...(data.units || []).map(ticketUnitLabel)] }
        if (remoteNotices && field.key === 'endDate') return { ...field, label: 'Válido até', required: false }
        if (field.key === 'tower') return { ...field, options: towerNames }
        if ((remotePackages || remoteVisitors) && field.key === 'unit') return { ...field, type: 'search', options: packageUnitOptions, placeholder: 'Digite para buscar a unidade' }
        return field
      })
      // Encomenda sem destinatário identificado: a portaria marca e registra sem torre e apartamento
      .filter((field) => !(remotePackages && form.noRecipient && ['tower', 'unit'].includes(field.key)))
      .flatMap((field) => remotePackages && role === 'portaria' && field.key === 'code'
        ? [{ key: 'noRecipient', label: 'Destinatário não identificado (sem apartamento na etiqueta)', type: 'checkbox' }, field]
        : [field])
      .flatMap((field) => staffPage && field.key === 'phone' && form.role === 'ADMIN' ? [field, ...residentAdminFields] : [field])
      // Comunicado do admin: pode se referir a um chamado, pelo campo ou mencionando @código no texto
      .flatMap((field) => remoteNotices && role === 'admin' && field.key === 'content'
        ? [{ ...field, hint: mentionHint(form.content, data.tickets) }, { key: 'ticket', label: 'Chamado relacionado (opcional)', type: 'search', options: (data.tickets || []).map(ticketOption), placeholder: 'Busque pelo código ou pelo título' }]
        : [field])
    : config.fields
  // Área comum: a aprovação só aparece para área que pode ser reservada.
  // Unidade: OCUPADO vem dos moradores; a ocupada só mostra esse status e as demais não podem escolhê-lo.
  const fields = (areasPage && !form.bookable ? baseFields.filter((field) => !['requiresApproval', 'feeValue', 'paymentInstructions'].includes(field.key)) : baseFields)
    .map((field) => config.collection === 'units' && field.key === 'status' ? unitStatusField(field, editing) : field)

  useEffect(() => { setComment('') }, [details?.id])

  const tabConfig = config.tabs[tab] || config.tabs[0]
  const visitorClock = config.collection === 'visitors' ? Date.now() : 0
  const unitsPage = config.collection === 'units'
  // Unidades: o que está pendente em cada uma (marca "+" na fachada e o filtro "Com pendência")
  const activity = unitsPage ? unitActivity(data) : null
  const rows = useMemo(() => {
    if (config.history) return records.filter((item) => matchesQuery(item, query) && (!filters.date || item.date === filters.date) && (!filters.user || item.user === filters.user) && (!filters.operation || item.type === filters.operation) && (!filters.unit || item.unit.toLowerCase().includes(filters.unit.toLowerCase())))
    const mode = tabConfig[2]
    const values = tabConfig[1]
    const serviceFilters = { query, statuses: mode ? [] : values, relation: mode === 'relation' ? values[0] : '', role: mode === 'role' ? values[0] : '', priority: mode === 'priority' ? values[0] : filters.priority, tower: filters.tower, unit: filters.unit, category: filters.category, doorman: filters.doorman, area: '' }
    const listed = service.listar(records, serviceFilters).filter((item) => !filters.date || item.date === filters.date || item.startDate === filters.date)
    return mode === 'pending' && activity ? listed.filter((item) => (activity.get(unitKey(item.tower, item.number)) || []).length) : listed
  }, [config.history, records, query, filters, service, tabConfig, visitorClock, activity])
  const unitCounts = unitsPage ? facadeSummary(records, activity) : null
  const tabCount = ([, values, mode]) => {
    if (!unitCounts) return null
    if (mode === 'pending') return unitCounts.pending
    return values.length ? values.reduce((sum, status) => sum + (unitCounts[status] || 0), 0) : unitCounts.total
  }

  // Vindo do painel ou do balcão: abre o registro, o formulário de cadastro ou a aba pedida. Depois de atendido, o
  // pedido sai do histórico (voltar pelo navegador não reabre o formulário)
  useEffect(() => {
    const state = location.state
    if (!state || handledNavigation.current === location.key) return
    const done = () => { handledNavigation.current = location.key; navigate(`${location.pathname}${location.search}`, { replace: true, state: null }) }
    if (state.create) { done(); if (config.action) startCreate(); return }
    if (state.tab) { done(); const index = config.tabs.findIndex(([label]) => label === state.tab); if (index >= 0) setTab(index); return }
    if (state.openId) {
      const record = records.find((item) => item.id === state.openId)
      if (!record) return
      done()
      if (state.action === 'pickup' && config.collection === 'packages' && role === 'portaria' && record.status === 'AGUARDANDO_RETIRADA') requestAction('package', record, 'Confirmar retirada', 'RETIRADA')
      else openDetails(record)
      return
    }
    done()
  }, [location, records])

  const hasFilters = query || Object.values(filters).some(Boolean) || tab > 0
  const resetFilters = () => { setQuery(''); setTab(0); setFilters({ tower: '', unit: '', priority: '', category: '', date: '', user: '', operation: '', doorman: '' }) }
  const setFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }))
  const flash = (message) => { setSaved(message); setTimeout(() => setSaved(''), 2600) }
  function startCreate() { setEditing(null); setForm(staffPage ? { role: 'PORTARIA' } : {}); setAutoMarks([]); setError(''); setOpen(true) }
  function startEdit(record) { setAutoMarks([]); setEditing(record); setForm(config.collection === 'units' ? { ...record, owner: record.owners?.[0] || '', resident: record.residents?.[0] || '' } : { ...record }); setError(''); setDetails(null); setOpen(true) }

  // Executa um comando na API mantendo o formulário/diálogo aberto em caso de erro
  async function runRemote(run, onError) {
    if (busy) return false
    setBusy(true)
    try { await run(); return true } catch (remoteError) { onError(remoteError.message); return false } finally { setBusy(false) }
  }

  // Resultado do leitor de etiqueta -> formulário. Só preenche e marca; registrar continua sendo uma ação da portaria.
  function applyLabel(apply) {
    const result = apply(formRef.current, autoMarks)
    formRef.current = result.form
    setForm(result.form)
    setAutoMarks(result.marks)
    setError('')
  }

  async function saveRecord() {
    if (areasPage) {
      let validation = validate(fields, form) || (areaNameTaken(records, form.name, editing?.id) ? 'Já existe uma área comum com este nome.' : '')
      if (!validation) { try { areaBody(form) } catch (bodyError) { validation = bodyError.message } }
      if (validation) { setError(validation); return }
      const patch = { ...form, requiresApproval: Boolean(form.bookable) && Boolean(form.requiresApproval) }
      if (remoteMode) {
        const ok = await runRemote(() => actions.saveAreaRemote(form, editing?.id), setError)
        if (!ok) return
      } else if (editing) {
        actions.updateArea(editing.id, patch)
      } else {
        actions.addArea(patch)
      }
      setOpen(false); flash(editing ? 'Área comum atualizada.' : 'Área comum cadastrada.')
      return
    }
    if (staffPage) {
      const validation = validate(fields, form) || basicValidation({ cpf: form.cpf, email: form.email, phone: form.phone })
      if (validation) { setError(validation); return }
      if (remoteMode) {
        const ok = await runRemote(() => actions.saveStaffRemote(form, editing?.id), setError)
        if (!ok) return
      } else if (editing) {
        actions.updateStaff(editing.id, form)
      } else {
        actions.addStaff(form)
      }
      setOpen(false); flash(editing ? 'Alterações salvas com sucesso.' : 'Usuário cadastrado. Ele já pode fazer o primeiro acesso com o CPF.')
      return
    }
    if (remoteVisitors) {
      const validation = validate(fields, form) || basicValidation({ cpf: form.cpf, phone: form.phone }) || (findPackageUnit(data.units, form) ? '' : 'Selecione uma unidade existente nesta Torre / Bloco.')
      if (validation) { setError(validation); return }
      const ok = await runRemote(() => actions.saveVisitorRemote(form), setError)
      if (ok) { setOpen(false); flash(form.authorized ? 'Visitante registrado e autorizado.' : 'Visitante registrado. Aguardando autorização.') }
      return
    }
    if (remoteTickets) {
      const validation = validate(fields, form)
      if (validation) { setError(validation); return }
      const ok = await runRemote(() => actions.openTicketRemote(form), setError)
      if (ok) { setOpen(false); flash('Chamado aberto.') }
      return
    }
    if (remoteNotices) {
      const validation = validate(fields, form) || (form.endDate && form.endDate < todayIso() ? 'A data final não pode estar no passado.' : '')
      if (validation) { setError(validation); return }
      const ok = await runRemote(() => actions.saveNoticeRemote(form, editing?.id), setError)
      if (ok) { setOpen(false); flash(editing ? 'Comunicado atualizado.' : 'Comunicado publicado.') }
      return
    }
    if (remotePackages) {
      const validation = validate(fields, form) || (form.noRecipient || findPackageUnit(data.units, form) ? '' : 'Selecione uma unidade existente nesta Torre / Bloco.')
      if (validation) { setError(validation); return }
      const ok = await runRemote(() => actions.addPackageRemote(form), setError)
      if (ok) { setOpen(false); flash(form.noRecipient ? 'Encomenda registrada sem destinatário. Localize pelo código na retirada.' : 'Encomenda registrada. Ela já aparece para a unidade.') }
      return
    }
    if (remoteMode) {
      const validation = validate(fields, form) || basicValidation(form, data.units) || (config.collection === 'units' && unitDuplicate(data.units, form, editing?.id) ? 'Já existe uma unidade com este número nesta Torre / Bloco.' : '')
      if (validation) { setError(validation); return }
      const save = config.collection === 'units' ? actions.saveUnitRemote : actions.saveResidentRemote
      const ok = await runRemote(() => save(form, editing?.id), setError)
      if (ok) { setOpen(false); flash(editing ? 'Alterações salvas com sucesso.' : config.collection === 'residents' ? 'Morador cadastrado. Ele já pode fazer o primeiro acesso com o CPF.' : 'Registro salvo com sucesso.') }
      return
    }
    const validation = validate(config.fields, form) || basicValidation(form, data.units) || (config.collection === 'notices' ? noticePeriodError(form) : '') || (config.collection === 'units' && unitDuplicate(data.units, form, editing?.id) ? 'Já existe uma unidade com este número nesta Torre / Bloco.' : '')
    if (validation) { setError(validation); return }
    if (editing) {
      if (config.collection === 'residents') actions.updateResident(editing.id, form)
      if (config.collection === 'units') actions.updateUnit(editing.id, unitEditPatch(editing, form))
      if (config.collection === 'notices') actions.updateNotice(editing.id, form)
      if (config.collection === 'tickets') actions.updateTicket(editing.id, form)
    } else {
      if (config.collection === 'visitors') actions.addVisitor(form, 'PORTARIA')
      if (config.collection === 'providers') actions.addProvider(form)
      if (config.collection === 'packages') actions.addPackage(form)
      if (config.collection === 'notices') actions.addNotice(form)
      if (config.collection === 'tickets') actions.addTicket(form)
      if (config.collection === 'residents') actions.addResident(form)
      if (config.collection === 'units') actions.addUnit(form)
    }
    setOpen(false); flash(editing ? 'Alterações salvas com sucesso.' : 'Registro salvo com sucesso.')
  }

  function requestAction(action, record, label, status) { setPendingAction({ action, record, label, status }) }
  async function confirmAction() {
    const { action, record, status } = pendingAction
    if (areasPage && action === 'area') {
      const active = status === 'ATIVO'
      if (remoteMode) {
        const ok = await runRemote(() => actions.setAreaActiveRemote(record.id, active), (message) => { setPendingAction(null); flash(message) })
        if (!ok) return
      } else {
        actions.updateArea(record.id, { active, status })
      }
      setPendingAction(null)
      setDetails(null)
      flash(active ? 'Área comum reativada.' : 'Área comum desativada. O histórico de reservas foi mantido.')
      return
    }
    if (staffPage && action === 'staff') {
      if (remoteMode) {
        const ok = await runRemote(() => actions.setStaffStatusRemote(record.id, status), (message) => { setPendingAction(null); flash(message) })
        if (!ok) return
      } else {
        actions.updateStaff(record.id, { status })
      }
      setPendingAction(null)
      setDetails((current) => current ? { ...current, status } : current)
      flash(status === 'ATIVO' ? 'Usuário reativado.' : 'Usuário desativado. Ele não consegue mais entrar no sistema.')
      return
    }
    if (remoteVisitors && action === 'visitor') {
      const ok = await runRemote(() => actions.setVisitorStatusRemote(record.id, status), (message) => { setPendingAction(null); flash(message) })
      if (!ok) return
      setPendingAction(null)
      setDetails(null)
      flash({ AUTORIZADO: 'Visita autorizada.', RECUSADO: 'Visita recusada.', ENTROU: 'Entrada registrada.', SAIU: 'Saída registrada.' }[status] || 'Status atualizado.')
      return
    }
    if (remoteTickets && action === 'ticket') {
      // Ao resolver, a solução aplicada (opcional) vai como comentário do histórico
      const ok = await runRemote(() => actions.updateTicketRemote(record.id, { status, comment: status === 'RESOLVIDO' ? solution : '' }), (message) => { setPendingAction(null); flash(message) })
      if (!ok) return
      setPendingAction(null)
      setSolution('')
      refreshTicket(record.id)
      flash('Status atualizado.')
      return
    }
    if (remoteReservations && action === 'reservation') {
      const ok = await runRemote(() => actions.setReservationStatusRemote(record.id, status), (message) => { setPendingAction(null); flash(message) })
      if (!ok) return
      setPendingAction(null)
      setDetails(null)
      flash(status === 'PAGAMENTO_CONFIRMADO' ? 'Pagamento confirmado. A reserva está confirmada.' : status === 'CONFIRMADA' ? 'Reserva aprovada.' : status === 'RECUSADA' ? 'Reserva recusada.' : 'Reserva cancelada.')
      return
    }
    if (remoteNotices && action === 'noticeDelete') {
      const ok = await runRemote(() => actions.deleteNoticeRemote(record.id), (message) => { setPendingAction(null); flash(message) })
      if (!ok) return
      setPendingAction(null)
      setDetails(null)
      flash('Comunicado excluído.')
      return
    }
    if (remotePackages && action === 'package') {
      // Erro de conferência ou de campo fica no diálogo, com os dados preenchidos, para corrigir e tentar de novo
      const ok = await runRemote(() => actions.withdrawPackageRemote(record, pickup), setPickupError)
      if (!ok) return
      setPendingAction(null)
      setPickup({})
      setDetails(null)
      flash('Retirada registrada.')
      return
    }
    if (remoteMode && ['resident', 'unitDelete'].includes(action)) {
      const run = action === 'unitDelete' ? () => actions.deleteUnitRemote(record.id) : () => actions.setResidentStatusRemote(record.id, status)
      const ok = await runRemote(run, (message) => { setPendingAction(null); flash(message) })
      if (!ok) return
      setPendingAction(null)
      setDetails(action === 'unitDelete' ? null : (current) => current ? { ...current, status } : current)
      flash(action === 'unitDelete' ? 'Unidade excluída.' : 'Status atualizado com sucesso.')
      return
    }
    if (action === 'visitor') {
      const entryError = status === 'ENTROU' ? visitorEntryError(data.visitors.find((item) => item.id === record.id)) : ''
      if (entryError) { setPendingAction(null); setDetails(null); flash(entryError); return }
      actions.setVisitorStatus(record.id, status)
    }
    if (action === 'provider') actions.setProviderStatus(record.id, status)
    if (action === 'package') actions.setPackageStatus(record.id, status)
    if (action === 'reservation') actions.setReservationStatus(record.id, status)
    if (action === 'notice') actions.updateNotice(record.id, { status })
    if (action === 'resident') actions.updateResident(record.id, { status })
    if (action === 'ticket') actions.updateTicket(record.id, { status })
    setDetails((current) => current ? { ...current, status } : current); setPendingAction(null); flash('Status atualizado com sucesso.')
  }

  // Chamado da API: o modal busca o detalhe com o histórico
  function openDetails(row) {
    setDetails(row)
    if (remoteTickets) refreshTicket(row.id)
  }
  function refreshTicket(id) {
    actions.loadTicketDetail(id).then((full) => setDetails((current) => current?.id === id ? full : current), () => {})
  }
  async function recategorize(record, categoryName) {
    const category = (data.ticketCategories || []).find((item) => item.name === categoryName)
    if (!category || category.id === record.categoryId) return
    const ok = await runRemote(() => actions.updateTicketRemote(record.id, { categoryId: category.id }), flash)
    if (ok) { refreshTicket(record.id); flash('Categoria alterada.') }
  }
  async function addRemoteComment() {
    const ok = await runRemote(() => actions.commentTicketRemote(details.id, comment), flash)
    if (ok) { setComment(''); refreshTicket(details.id); flash('Comentário adicionado.') }
  }

  function detailActions(record) {
    if (config.collection === 'visitors') {
      // A administração só consulta a portaria (CONDO-12); o backend também recusa as operações dela
      if (role !== 'portaria') return null
      // Na API, uma autorização ainda não usada também pode ser revogada (recusada)
      const buttons = record.status === 'PENDENTE' ? [['Autorizar', 'AUTORIZADO'], ['Recusar', 'RECUSADO']] : record.status === 'AUTORIZADO' ? [['Registrar entrada', 'ENTROU'], ...(remoteVisitors ? [['Revogar autorização', 'RECUSADO']] : [])] : record.status === 'ENTROU' ? [['Registrar saída', 'SAIU']] : []
      return buttons.map(([label, status]) => <button key={status} className={status === 'RECUSADO' ? 'danger-button' : 'primary-button'} onClick={() => requestAction('visitor', record, label, status)}>{label}</button>)
    }
    if (config.collection === 'providers') {
      const buttons = record.status === 'ESPERADO' ? [['Registrar entrada', 'ENTROU']] : record.status === 'ENTROU' ? [['Registrar saída', 'SAIU']] : []
      return buttons.map(([label, status]) => <button key={status} className="primary-button" onClick={() => requestAction('provider', record, label, status)}>{label}</button>)
    }
    if (config.collection === 'packages' && role === 'portaria' && record.status === 'AGUARDANDO_RETIRADA') return <button className="primary-button" onClick={() => requestAction('package', record, 'Confirmar retirada', 'RETIRADA')}>Confirmar retirada</button>
    if (remoteReservations && record.status === 'AGUARDANDO_APROVACAO') return <><button className="primary-button" onClick={() => requestAction('reservation', record, 'Aprovar reserva', 'CONFIRMADA')}>Aprovar</button><button className="danger-button" onClick={() => requestAction('reservation', record, 'Recusar reserva', 'RECUSADA')}>Recusar</button><button className="danger-button" onClick={() => requestAction('reservation', record, 'Cancelar reserva', 'CANCELADA')}>Cancelar excepcionalmente</button></>
    if (remoteReservations && record.status === 'AGUARDANDO_PAGAMENTO') return role === 'admin' ? <><button className="primary-button" onClick={() => requestAction('reservation', record, 'Confirmar pagamento', 'PAGAMENTO_CONFIRMADO')}>Confirmar pagamento</button><button className="danger-button" onClick={() => requestAction('reservation', record, 'Cancelar reserva', 'CANCELADA')}>Cancelar reserva</button></> : null
    if (remoteReservations && record.status !== 'CONFIRMADA') return null
    if (config.collection === 'reservations' && !['CANCELADA', 'CONCLUIDA'].includes(record.status)) return <button className="danger-button" onClick={() => requestAction('reservation', record, 'Cancelar reserva', 'CANCELADA')}>Cancelar excepcionalmente</button>
    if (areasPage) return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button><button className={record.status === 'ATIVO' ? 'danger-button' : 'primary-button'} onClick={() => requestAction('area', record, record.status === 'ATIVO' ? 'Desativar área comum' : 'Reativar área comum', record.status === 'ATIVO' ? 'AREA_INATIVA' : 'ATIVO')}>{record.status === 'ATIVO' ? 'Desativar' : 'Reativar'}</button></>
    if (remoteNotices) return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button><button className="danger-button" onClick={() => requestAction('noticeDelete', record, 'Excluir comunicado', 'EXCLUIDO')}>Excluir</button></>
    if (config.collection === 'notices') return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button>{record.status === 'ATIVO' && <button className="danger-button" onClick={() => requestAction('notice', record, 'Encerrar comunicado', 'ENCERRADO')}>Encerrar</button>}</>
    if (config.collection === 'residents') return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button><button className={record.status === 'ATIVO' ? 'danger-button' : 'primary-button'} onClick={() => requestAction('resident', record, record.status === 'ATIVO' ? 'Desativar morador' : 'Ativar morador', record.status === 'ATIVO' ? 'INATIVO' : 'ATIVO')}>{record.status === 'ATIVO' ? 'Desativar' : 'Ativar'}</button></>
    if (staffPage) return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button><button className={record.status === 'ATIVO' ? 'danger-button' : 'primary-button'} onClick={() => requestAction('staff', record, record.status === 'ATIVO' ? 'Desativar usuário' : 'Ativar usuário', record.status === 'ATIVO' ? 'INATIVO' : 'ATIVO')}>{record.status === 'ATIVO' ? 'Desativar' : 'Ativar'}</button></>
    if (config.collection === 'units' && remoteMode) return <><button className="secondary-button" onClick={() => startEdit(record)}>Editar</button><button className="danger-button" onClick={() => requestAction('unitDelete', record, 'Excluir unidade', 'EXCLUIDA')}>Excluir</button></>
    if (config.collection === 'units') return <button className="secondary-button" onClick={() => startEdit(record)}>Editar e gerenciar vínculos</button>
    // Na API só a administração muda status e categoria; ENCERRADO é final
    if (remoteTickets) return role === 'admin' && record.status !== 'ENCERRADO'
      ? <div className="ticket-actions"><select aria-label="Categoria do chamado" value={record.category} disabled={busy} onChange={(event) => recategorize(record, event.target.value)}>{[...new Set([record.category, ...ticketCategoryNames])].filter(Boolean).map((name) => <option key={name}>{name}</option>)}</select>{ticketNextStatuses(record.status).map((status) => <button className="secondary-button" key={status} onClick={() => requestAction('ticket', record, `Alterar para ${statusLabel(status)}`, status)}>{statusLabel(status)}</button>)}</div>
      : null
    if (config.collection === 'tickets') return <div className="ticket-actions"><select aria-label="Prioridade do chamado" value={record.priority} onChange={(event) => { actions.updateTicket(record.id, { priority: event.target.value }); setDetails({ ...record, priority: event.target.value }); flash('Prioridade atualizada.') }}><option>BAIXA</option><option>NORMAL</option><option>ALTA</option><option>URGENTE</option></select>{ticketNextStatuses(record.status).map((status) => <button className="secondary-button" key={status} onClick={() => requestAction('ticket', record, `Alterar para ${statusLabel(status)}`, status)}>{statusLabel(status)}</button>)}</div>
    return null
  }

  const showTower = !config.history && records.some((item) => item.tower)
  const showUnit = !config.history && records.some((item) => item.unit)
  const showPriority = !config.history && tabConfig[2] !== 'priority' && records.some((item) => item.priority)
  const showCategory = !config.history && records.some((item) => item.category)
  const showDoorman = !config.history && records.some((item) => item.doorman)

  return <DesktopLayout role={role}>
    <section className="entity-page">
      <div className="entity-heading"><div><h1>{config.title}</h1><p>{config.subtitle}</p></div><div className="entity-heading-actions">{remoteMode && config.collection === 'units' && ['', 'VERTICAL'].includes(data.condominium.model || '') && <Link className="secondary-button" to="/admin/torres/novas">Adicionar torres pelo assistente</Link>}{remoteMode && config.collection === 'units' && <button className="secondary-button" onClick={() => { setTowerForm({ name: '' }); setError('') }}>+ Nova torre</button>}{remoteMode && config.collection === 'units' && towerNames.length > 0 && <button className="danger-button" onClick={() => { setTowerDelete({ tower: '' }); setError('') }}>Excluir torre</button>}{config.action && <button className="desktop-primary" onClick={startCreate}>+ {config.action}</button>}</div></div>
      <div className="entity-toolbar"><div className="entity-toolbar__esq">{unitsPage && <div className="seg" role="group" aria-label="Visualização das unidades">{[['fachada', 'Fachada'], ['lista', 'Lista']].map(([key, label]) => <button type="button" key={key} aria-pressed={unitView === key} className={unitView === key ? 'on' : ''} onClick={() => setUnitView(key)}>{label}</button>)}</div>}<div className="tabs">{config.tabs.map((tabItem, index) => { const [label] = tabItem; const count = tabCount(tabItem); return <button aria-pressed={tab === index} className={tab === index ? 'active' : ''} onClick={() => setTab(index)} key={label}>{label}{count !== null && <small className="tab-count">{count}</small>}</button> })}</div></div><label className="search-box"><Search size={17} /><input aria-label="Buscar registros" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar registros..." /></label></div>
      <div className="advanced-filters">
        {showTower && <label>Torre / Bloco<select value={filters.tower} onChange={(event) => setFilter('tower', event.target.value)}><option value="">Todas</option>{(remoteMode ? towerNames : towers).map((item) => <option key={item}>{item}</option>)}</select></label>}
        {showUnit && <label>Unidade<input value={filters.unit} onChange={(event) => setFilter('unit', event.target.value)} placeholder="Ex.: 203" /></label>}
        {showPriority && <label>Prioridade<select value={filters.priority} onChange={(event) => setFilter('priority', event.target.value)}><option value="">Todas</option>{priorities.map((item) => <option key={item}>{item}</option>)}</select></label>}
        {showCategory && <label>Categoria<select value={filters.category} onChange={(event) => setFilter('category', event.target.value)}><option value="">Todas</option>{[...new Set(records.map((item) => item.category))].map((item) => <option key={item}>{item}</option>)}</select></label>}
        {showDoorman && <label>Porteiro<select value={filters.doorman} onChange={(event) => setFilter('doorman', event.target.value)}><option value="">Todos</option>{[...new Set(records.map((item) => item.doorman))].map((item) => <option key={item}>{item}</option>)}</select></label>}
        {config.history && <><label>Data<input type="date" value={filters.date} onChange={(event) => setFilter('date', event.target.value)} /></label><label>Operação<select value={filters.operation} onChange={(event) => setFilter('operation', event.target.value)}><option value="">Todas</option>{[...new Set(records.map((item) => item.type))].map((item) => <option key={item}>{item}</option>)}</select></label><label>Unidade<input value={filters.unit} onChange={(event) => setFilter('unit', event.target.value)} /></label><label>Usuário<select value={filters.user} onChange={(event) => setFilter('user', event.target.value)}><option value="">Todos</option>{[...new Set(records.map((item) => item.user))].map((item) => <option key={item}>{item}</option>)}</select></label></>}
        {hasFilters && <button className="clear-filters" onClick={resetFilters}>Limpar filtros</button>}
      </div>
      {unitsPage && unitView === 'fachada' && rows.length > 0 && remoteState?.status !== 'loading' && remoteState?.status !== 'error'
        ? <section className="painel painel--fachada" aria-label="Fachada das unidades"><Facade towers={buildFacade(rows, { model: data.condominium.model, activity })} selectedId={details?.id} onSelect={openDetails} /><FacadeLegend /></section>
        : <div className="table-wrap">{!(unitsPage && unitView === 'fachada') && <table><thead><tr>{config.columns.map(([label, key]) => <th className={key === 'status' ? 'status-column' : undefined} key={label}>{label}</th>)}<th className="action-column"><span className="sr-only">Ações</span></th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="is-clickable" onClick={(event) => { if (!event.target.closest('button, a, input, select, textarea')) openDetails(row) }}>{config.columns.map(([label, key, secondKey], columnIndex) => { const value = cellValue(row, key, secondKey); const badge = key === 'status' || key === 'priority'; return <td className={key === 'status' ? 'status-column' : columnIndex === 0 ? 'identity-column' : undefined} key={label}>{badge ? <StatusBadge status={value.first}>{statusLabel(value.first)}</StatusBadge> : <span className="cell-stack"><strong>{value.first}</strong>{value.second && <small>{value.second}</small>}{columnIndex === 0 && row.status && <span className="compact-row-status"><StatusBadge status={row.status}>{statusLabel(row.status)}</StatusBadge></span>}</span>}</td>})}<td className="action-column"><button type="button" className="row-action row-action--icon" aria-label="Ver detalhes" title="Ver detalhes" onClick={() => openDetails(row)}><ChevronRight size={18} aria-hidden="true" /></button></td></tr>)}</tbody></table>}{remoteState?.status === 'loading' ? <div className="empty-state" role="status"><strong>Carregando registros...</strong></div> : remoteState?.status === 'error' ? <div className="empty-state" role="alert"><strong>{remoteState.error}</strong><button className="text-link" onClick={() => (['units', 'residents', 'staff'].includes(config.collection) ? actions.reloadCadastros() : actions.reloadCollection(config.collection))}>Tentar novamente</button></div> : rows.length === 0 && <EmptyState title={emptyMessage(config.collection, Boolean(records.length && hasFilters))} onClear={records.length && hasFilters ? resetFilters : undefined} />}</div>}
      <div className="pagination"><span>Mostrando {rows.length} de {records.length} registros</span></div>
    </section>
    <Modal open={open} title={editing ? `Editar ${config.title.toLowerCase()}` : config.action || 'Novo registro'} onClose={() => setOpen(false)} onConfirm={saveRecord} confirmLabel={busy ? 'Salvando...' : editing ? 'Salvar alterações' : (type.includes('encomendas') ? 'Registrar' : 'Salvar')}>{remotePackages && role === 'portaria' && !editing && <Suspense fallback={<p className="etiqueta__linha" role="status">Carregando o leitor de etiqueta...</p>}><EtiquetaScanner units={data.units} recipient={form.recipient} onResult={(leitura) => applyLabel((current, marks) => { const r = aplicarLeitura(current, leitura, marks); return { form: r.form, marks: r.marcas } })} onPick={(morador) => applyLabel((current, marks) => { const r = aplicarMorador(current, morador, marks); return { form: r.form, marks: r.marcas } })} onRejectRecipient={() => applyLabel((current, marks) => { const r = esquecerDestinatario(current, marks); return { form: r.form, marks: r.marcas } })} /></Suspense>}<DynamicForm fields={fields} values={form} autoKeys={autoMarks} onChange={(key, value) => { if (remotePackages) { const r = editarCampo(formRef.current, autoMarks, key, value, data.units || []); setForm(r.form); setAutoMarks(r.marcas) } else { setForm((current) => ({ ...current, [key]: value, ...(remoteVisitors && key === 'tower' ? { unit: '' } : {}) })) } setError('') }} error={error} /></Modal>
    <Modal variant="drawer" open={Boolean(details)} title={details ? (unitsPage ? `Unidade ${details.number}${details.tower ? ` · ${details.tower}` : ''}` : `Detalhes · ${details.code || (isUuid(details.id) ? details.title || details.name || '' : details.id)}`) : 'Detalhes'} onClose={() => setDetails(null)} >{details && config.collection === 'tickets' && <TicketSteps status={details.status} openedAt={details.openedAt} />}<RecordDetails record={details} collection={config.collection} />{details && unitsPage && <UnitActivity unit={details} data={data} />}{details && <div className="detail-actions">{detailActions(details)}</div>}{details && config.collection === 'tickets' && !(remoteTickets && details.status === 'ENCERRADO') && <div className="comment-box"><label>Adicionar comentário<textarea value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Descreva a atualização" /></label><button className="secondary-button" disabled={!comment.trim() || busy} onClick={() => { if (remoteTickets) { addRemoteComment(); return } actions.updateTicket(details.id, { comments: [...(details.comments || []), comment] }); setDetails({ ...details, comments: [...(details.comments || []), comment] }); setComment(''); flash('Comentário adicionado.') }}>Adicionar comentário</button></div>}</Modal>
    <ConfirmDialog open={Boolean(pendingAction)} title={pendingAction?.label} message={confirmationMessage(pendingAction?.record, pendingAction?.label, pendingAction?.status)} destructive={['RECUSADO', 'CANCELADA', 'ENCERRADO', 'INATIVO', 'EXCLUIDA', 'EXCLUIDO', 'AREA_INATIVA'].includes(pendingAction?.status)} confirmLabel={busy ? 'Aguarde...' : pendingAction?.label || 'Confirmar'} onCancel={() => { setPendingAction(null); setSolution(''); setPickup({}); setPickupError('') }} onConfirm={confirmAction} error={pendingAction?.action === 'package' ? pickupError : ''}>{remotePackages && pendingAction?.action === 'package' && <PickupFields record={pendingAction.record} values={pickup} towers={towerNames} units={data.units} onChange={(key, value) => { setPickup((current) => ({ ...current, [key]: value })); setPickupError('') }} />}{pendingAction?.action === 'ticket' && pendingAction?.status === 'RESOLVIDO' && <label className="confirm-extra">Solução aplicada (opcional)<textarea value={solution} onChange={(event) => setSolution(event.target.value)} placeholder="Ex.: disjuntor trocado pela empresa de manutenção" /></label>}</ConfirmDialog>
    <Modal open={Boolean(towerForm)} title="Nova torre" onClose={() => setTowerForm(null)} onConfirm={async () => { const ok = await runRemote(() => actions.createTower(towerForm.name), setError); if (ok) { setTowerForm(null); flash('Torre cadastrada.') } }} confirmLabel={busy ? 'Salvando...' : 'Salvar'}><DynamicForm fields={[{ key: 'name', label: 'Nome da torre / bloco', required: true }]} values={towerForm || {}} onChange={(key, value) => { setTowerForm((current) => ({ ...current, [key]: value })); setError('') }} error={towerForm ? error : ''} columns={false} /></Modal>
    <Modal open={Boolean(towerDelete)} title={towerDelete?.tower ? `Excluir a ${towerDelete.tower}?` : 'Excluir torre'} intent="danger" busy={busy} confirmDisabled={!towerDelete?.tower || (towerDelete.confirm || '').trim().toLowerCase() !== towerDelete.tower.trim().toLowerCase()} onClose={() => setTowerDelete(null)} onConfirm={async () => {
      const tower = (data.towers || []).find((item) => item.name === towerDelete.tower)
      if (!tower) { setError('Selecione a torre que será excluída.'); return }
      const ok = await runRemote(() => actions.deleteTowerRemote(tower.id), setError)
      if (ok) { setTowerDelete(null); setDetails(null); flash(`Torre "${tower.name}" excluída com as unidades dela.`) }
    }} confirmLabel={busy ? 'Excluindo...' : 'Excluir torre e unidades'}><DynamicForm fields={[{ key: 'tower', label: 'Torre / Bloco', type: 'select', options: towerNames, required: true }, ...(towerDelete?.tower ? [{ key: 'confirm', label: `Para confirmar, digite “${towerDelete.tower}”` }] : [])]} values={towerDelete || {}} onChange={(key, value) => { setTowerDelete((current) => ({ ...current, [key]: value, ...(key === 'tower' ? { confirm: '' } : {}) })); setError('') }} error={towerDelete ? error : ''} columns={false} /><p className="confirm-extra">{towerDeletionMessage(towerDelete?.tower, data.units)}</p>{towerDelete?.tower && <p className="dlg-aviso">Não dá para desfazer.</p>}</Modal>
    <div role="status" aria-live="polite" aria-atomic="true">{saved && <div className="toast">{saved}</div>}</div>
  </DesktopLayout>
}
