// src/views/RFPAnalyzer.jsx
// Análisis automático de RFPs con IA para decisión go/no-go
import { useState, useEffect, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Upload, Card, Tag, Button, Timeline, Select, Input, Table, Spin, Dropdown, Empty, Progress,
  Tabs, Modal, Segmented, Checkbox, Alert, notification
} from 'antd'
import {
  InboxOutlined, FileTextOutlined, PlusOutlined, ArrowLeftOutlined, FileWordOutlined,
  DeleteOutlined, TrophyOutlined, MoreOutlined, UnorderedListOutlined, WarningOutlined,
  TeamOutlined, LoadingOutlined, ReloadOutlined, CheckCircleFilled, MinusCircleFilled,
  CloseCircleFilled, SearchOutlined, EditOutlined, ContainerOutlined, RollbackOutlined
} from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'
import RFPTags from '../components/RFPTags'
import RFPScoring from '../components/RFPScoring'
import RFPRequirements from '../components/RFPRequirements'
import '../styles/rfp-analyzer.css'

const { Dragger } = Upload

const VIABILITY_CONFIG = {
  alta: { label: 'Alta', tag: 'success', icon: <CheckCircleFilled /> },
  media: { label: 'Media', tag: 'warning', icon: <MinusCircleFilled /> },
  baja: { label: 'Baja', tag: 'error', icon: <CloseCircleFilled /> }
}

const AREAS = ['Comercial', 'Técnica', 'Legal', 'Marketing', 'Seguridad IT / GDPR', 'Medio Ambiente', 'Operaciones', 'Otra']

const SECTION_STATUS = [
  { value: 'pending', label: 'Pendiente' },
  { value: 'in_progress', label: 'En progreso' },
  { value: 'completed', label: 'Hecho' }
]

const ANALYSIS_STEPS = {
  viability: { label: 'Paso 1 de 2 · Leyendo el pliego y evaluando la viabilidad', percent: 25 },
  requirements: { label: 'Paso 2 de 2 · Extrayendo requisitos', percent: 70 }
}

const DECISION_CONFIG = {
  pending: { label: 'Pendiente', tag: 'default' },
  go: { label: 'Go', tag: 'success', icon: <CheckCircleFilled /> },
  'no-go': { label: 'No-go', tag: 'error', icon: <CloseCircleFilled /> }
}

const SCORE_RECOMMENDATION = { go: 'Go', review: 'Revisar', no_go: 'No-go' }

const SEVERITY_CONFIG = {
  high: { label: 'Alto', tag: 'error', color: 'red', order: 0 },
  medium: { label: 'Medio', tag: 'warning', color: 'orange', order: 1 },
  low: { label: 'Bajo', tag: 'default', color: 'gray', order: 2 }
}

const EMPTY_FILTERS = { viability: undefined, decision: undefined, search: '', showArchived: false }

const RUNNING_KEY = 'rfp-analysis-running'
const RESUME_WINDOW_MS = 15 * 60 * 1000

const readRunning = () => {
  try { return JSON.parse(localStorage.getItem(RUNNING_KEY)) || {} } catch { return {} }
}

const writeRunning = (value) => {
  try { localStorage.setItem(RUNNING_KEY, JSON.stringify(value)) } catch { /* sin persistencia */ }
}

const isArchived = (rfp) => rfp.status === 'archivada'

const formatDate = (date, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(date).toLocaleDateString('es-ES', opts)

const formatElapsed = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const daysUntil = (date) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  return Math.round((target - today) / (1000 * 60 * 60 * 24))
}

function DeadlineTag({ date, loud = false }) {
  const days = daysUntil(date)
  if (days < 0) return <Tag color={loud ? 'error' : 'default'}>{loud ? 'Vencida sin decisión' : 'Vencida'}</Tag>
  if (days === 0) return <Tag color="error">Hoy</Tag>
  return <Tag color={days <= 7 ? 'error' : 'processing'}>{days === 1 ? 'Queda 1 día' : `Quedan ${days} días`}</Tag>
}

function AnalysisProgress({ info, now }) {
  return (
    <div className="rfp-row-progress" role="status" aria-live="polite">
      <span className="rfp-row-progress-label">
        <LoadingOutlined aria-hidden="true" /> {ANALYSIS_STEPS[info.step].label}
      </span>
      <Progress percent={ANALYSIS_STEPS[info.step].percent} size="small" showInfo={false} />
      <span className="rfp-row-progress-time">
        {formatElapsed(now - info.startedAt)} transcurridos · suele tardar entre 1 y 2 minutos
      </span>
    </div>
  )
}

const apiError = (error, fallback) => {
  if (error.code === 'ECONNABORTED') return `${fallback}: el servidor tardó demasiado. Inténtalo de nuevo en unos minutos.`
  return `${fallback}: ${error.response?.data?.error || error.message}`
}

const authHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.')
  return { Authorization: `Bearer ${session.access_token}` }
}

// Recomendación combinada: manda la puntuación del equipo; si no hay, la viabilidad de la IA
const suggestDecision = (rfp) => {
  const rec = rfp.scoring?.score_total != null ? rfp.scoring.recommendation : null
  if (rec === 'go') return 'go'
  if (rec === 'no_go') return 'no-go'
  if (rec === 'review') return null
  if (rfp.viability === 'alta') return 'go'
  if (rfp.viability === 'baja') return 'no-go'
  return null
}

const contradictsEvidence = (rfp, decision) => {
  const rec = rfp.scoring?.score_total != null ? rfp.scoring.recommendation : null
  if (decision === 'go') return rfp.viability === 'baja' || rec === 'no_go'
  if (decision === 'no-go') return rfp.viability === 'alta' || rec === 'go'
  return false
}

export default function RFPAnalyzer() {
  const navigate = useNavigate()
  const { id: routeId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const [modal, modalContextHolder] = Modal.useModal()
  const [notify, notifyContextHolder] = notification.useNotification()
  const [rfps, setRfps] = useState([])
  const [currentRfp, setCurrentRfp] = useState(null)
  const [currentTags, setCurrentTags] = useState([])
  const [team, setTeam] = useState([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [analysisSteps, setAnalysisSteps] = useState({})
  const [now, setNow] = useState(Date.now())
  const [generating, setGenerating] = useState(null)
  const [fileList, setFileList] = useState([])
  const [rfpName, setRfpName] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [sortBy, setSortBy] = useState('deadline')
  const [showNewRfpModal, setShowNewRfpModal] = useState(false)
  const [decisionDraft, setDecisionDraft] = useState(null)
  const [showReason, setShowReason] = useState(false)
  const [bulk, setBulk] = useState({ area: undefined, user: undefined })
  const currentRfpId = useRef(null)
  const resumed = useRef(false)
  currentRfpId.current = currentRfp?.id || null

  const activeTab = searchParams.get('tab') || 'overview'
  const setActiveTab = (key) => setSearchParams(key === 'overview' ? {} : { tab: key }, { replace: true })
  const openRfp = (id) => navigate(`/rfp-analyzer/${id}`)

  useEffect(() => {
    loadRfps()
    loadTeam()
  }, [])

  useEffect(() => {
    if (resumed.current) return
    resumed.current = true
    const running = readRunning()
    const fresh = Object.entries(running).filter(([, info]) => Date.now() - info.startedAt < RESUME_WINDOW_MS)
    writeRunning(Object.fromEntries(fresh))
    fresh.forEach(([id, info]) => {
      message.info(`Retomando el análisis de «${info.name}»`)
      runAnalysis(id, info.name, { from: info.step, startedAt: info.startedAt })
    })
  }, [])

  useEffect(() => {
    if (routeId) {
      if (currentRfpId.current !== routeId) loadRfpDetail(routeId)
    } else {
      setCurrentRfp(null)
      setShowReason(false)
      setDecisionDraft(null)
    }
  }, [routeId])

  const analyzing = Object.keys(analysisSteps).length > 0
  useEffect(() => {
    if (!analyzing) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [analyzing])

  const loadRfps = async () => {
    try {
      setLoading(true)
      const response = await axios.get('/api/analyze-rfp', {
        headers: await authHeaders(),
        timeout: 15000
      })
      setRfps(response.data || [])
    } catch (error) {
      console.error('Error loading RFPs:', error)
      message.error(apiError(error, 'No se pudieron cargar las RFPs'))
      setRfps([])
    } finally {
      setLoading(false)
    }
  }

  const loadTeam = async () => {
    try {
      const response = await axios.get('/api/rfp-team', { headers: await authHeaders() })
      setTeam(response.data || [])
    } catch (error) {
      console.error('Error loading team:', error)
    }
  }

  const markStep = (rfpId, info) => {
    setAnalysisSteps(prev => {
      const next = { ...prev }
      if (info) next[rfpId] = info
      else delete next[rfpId]
      return next
    })
    const running = readRunning()
    if (info) running[rfpId] = info
    else delete running[rfpId]
    writeRunning(running)
  }

  const runAnalysis = async (rfpId, rfpLabel, { from = 'viability', startedAt = Date.now() } = {}) => {
    const key = `analysis-${rfpId}`
    try {
      const headers = await authHeaders()

      if (from === 'viability') {
        markStep(rfpId, { step: 'viability', startedAt, name: rfpLabel })
        await axios.post(`/api/analyze-rfp/${rfpId}/process`, {}, { headers, timeout: 290000 })
      }

      markStep(rfpId, { step: 'requirements', startedAt, name: rfpLabel })
      await axios.post(`/api/analyze-rfp/${rfpId}/process-requirements`, {}, { headers, timeout: 290000 })

      notify.success({
        key,
        message: `Análisis de «${rfpLabel}» completado`,
        description: `Viabilidad, requisitos y reparto listos para revisar (${formatElapsed(Date.now() - startedAt)}).`,
        duration: 10,
        actions: (
          <Button type="primary" size="small" onClick={() => { notify.destroy(key); openRfp(rfpId) }}>
            Abrir
          </Button>
        )
      })
    } catch (error) {
      console.error('Error analyzing RFP:', error)
      notify.error({
        key,
        message: `El análisis de «${rfpLabel}» falló`,
        description: apiError(error, 'Detalle'),
        duration: 0,
        actions: (
          <Button size="small" onClick={() => { notify.destroy(key); runAnalysis(rfpId, rfpLabel) }}>
            Reintentar
          </Button>
        )
      })
    } finally {
      markStep(rfpId, null)
      await loadRfps()
      if (currentRfpId.current === rfpId) await loadRfpDetail(rfpId)
    }
  }

  const handleUpload = async () => {
    const name = rfpName.trim()
    if (!name || fileList.length === 0) return

    try {
      setUploading(true)
      const formData = new FormData()
      formData.append('name', name)
      fileList.forEach(file => formData.append('files', file))

      const response = await axios.post('/api/analyze-rfp', formData, {
        headers: { ...(await authHeaders()), 'Content-Type': 'multipart/form-data' },
        timeout: 60000
      })

      closeNewRfpModal()
      await loadRfps()
      runAnalysis(response.data.id, name)
    } catch (error) {
      console.error('Error uploading RFP:', error)
      message.error(apiError(error, 'No se pudo subir el documento'))
    } finally {
      setUploading(false)
    }
  }

  const closeNewRfpModal = () => {
    setShowNewRfpModal(false)
    setRfpName('')
    setFileList([])
  }

  const loadRfpDetail = async (rfpId) => {
    try {
      setLoading(true)
      const response = await axios.get(`/api/analyze-rfp/${rfpId}`, { headers: await authHeaders() })
      setCurrentRfp(response.data)
      setCurrentTags(response.data.tags || [])
    } catch (error) {
      console.error('Error loading RFP:', error)
      message.error(apiError(error, 'No se pudo abrir la RFP'))
      navigate('/rfp-analyzer', { replace: true })
    } finally {
      setLoading(false)
    }
  }

  const setArchived = async (rfp, archived) => {
    const status = archived ? 'archivada' : (rfp.viability ? 'analizada' : 'nueva')
    try {
      await axios.patch(`/api/rfp-status/${rfp.id}`, { status }, { headers: await authHeaders() })
      setRfps(prev => prev.map(r => (r.id === rfp.id ? { ...r, status } : r)))
      if (currentRfpId.current === rfp.id) setCurrentRfp(c => ({ ...c, status }))
      message.success(archived ? `«${rfp.name}» archivada` : `«${rfp.name}» vuelve a estar activa`)
    } catch (error) {
      console.error('Error updating status:', error)
      message.error(apiError(error, archived ? 'No se pudo archivar' : 'No se pudo reactivar'))
    }
  }

  const deleteRfp = (rfp) => {
    modal.confirm({
      title: `¿Eliminar «${rfp.name}»?`,
      content: 'Se eliminarán el documento, el análisis, los requisitos y el reparto de trabajo. Esta acción no se puede deshacer.',
      okText: 'Eliminar',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await axios.delete(`/api/analyze-rfp/${rfp.id}`, { headers: await authHeaders() })
          message.success('RFP eliminada')
          setRfps(prev => prev.filter(r => r.id !== rfp.id))
        } catch (error) {
          console.error('Error deleting RFP:', error)
          message.error(apiError(error, 'No se pudo eliminar la RFP'))
        }
      }
    })
  }

  const confirmReanalyze = (rfp) => {
    if (rfp.status === 'nueva') {
      runAnalysis(rfp.id, rfp.name)
      return
    }
    modal.confirm({
      title: `¿Reanalizar «${rfp.name}»?`,
      content: 'Se sustituirán la viabilidad, los requisitos y el reparto de trabajo actuales, incluidos los responsables asignados.',
      okText: 'Reanalizar',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: () => { runAnalysis(rfp.id, rfp.name) }
    })
  }

  const generateDocument = async (type) => {
    try {
      setGenerating(type)
      const endpoint = type === 'viability'
        ? `/api/rfp-generate-viability/${currentRfp.id}`
        : `/api/rfp-generate-tasks/${currentRfp.id}`

      const response = await axios.post(endpoint, {}, {
        headers: await authHeaders(),
        responseType: 'blob'
      })

      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      const fileName = type === 'viability'
        ? `Informe_Viabilidad_${currentRfp.name}.docx`
        : `Plan_Reparto_Tareas_${currentRfp.name}.docx`
      link.href = url
      link.download = fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)

      message.success(`Descargado «${fileName}»`)
    } catch (error) {
      console.error('Error generating document:', error)
      message.error(apiError(error, 'No se pudo generar el documento'))
    } finally {
      setGenerating(null)
    }
  }

  const updateSection = async (sectionId, field, value) => {
    const previous = currentRfp.sections
    setCurrentRfp(rfp => ({
      ...rfp,
      sections: rfp.sections.map(s => (s.id === sectionId ? { ...s, [field]: value } : s))
    }))
    try {
      await axios.put(`/api/rfp-sections/${sectionId}`, { [field]: value }, { headers: await authHeaders() })
    } catch (error) {
      console.error('Error updating section:', error)
      setCurrentRfp(rfp => ({ ...rfp, sections: previous }))
      message.error(apiError(error, 'No se pudo guardar el cambio'))
    }
  }

  const saveDecision = async ({ decision, reason }) => {
    try {
      const response = await axios.patch(
        `/api/rfp-status/${currentRfp.id}`,
        { decision, decision_reason: decision === 'pending' ? null : (reason || '').trim() },
        { headers: await authHeaders() }
      )
      const { decision: d, decision_reason, decision_date } = response.data
      setCurrentRfp(rfp => ({ ...rfp, decision: d, decision_reason, decision_date }))
      setRfps(prev => prev.map(r => (r.id === currentRfp.id ? { ...r, decision: d, decision_reason, decision_date } : r)))
      setDecisionDraft(null)
      message.success(decision === 'pending' ? 'Decisión retirada' : `Decisión registrada: ${DECISION_CONFIG[decision].label}`)
    } catch (error) {
      console.error('Error saving decision:', error)
      message.error(apiError(error, 'No se pudo guardar la decisión'))
    }
  }

  const retractDecision = () => {
    const current = DECISION_CONFIG[currentRfp.decision]?.label
    modal.confirm({
      title: `¿Retirar la decisión «${current}»?`,
      content: currentRfp.decision_reason
        ? `La RFP volverá a «Pendiente» y se borrará el motivo: «${currentRfp.decision_reason}».`
        : 'La RFP volverá a «Pendiente».',
      okText: 'Retirar decisión',
      cancelText: 'Mantener',
      onOk: () => saveDecision({ decision: 'pending' })
    })
  }

  const bulkAssign = async () => {
    const targets = currentRfp.sections.filter(s => s.area === bulk.area)
    if (!bulk.user || targets.length === 0) return
    const previous = currentRfp.sections
    setCurrentRfp(rfp => ({
      ...rfp,
      sections: rfp.sections.map(s => (s.area === bulk.area ? { ...s, responsible_user_id: bulk.user } : s))
    }))
    try {
      const headers = await authHeaders()
      await Promise.all(targets.map(s =>
        axios.put(`/api/rfp-sections/${s.id}`, { responsible_user_id: bulk.user }, { headers })
      ))
      const person = team.find(u => u.user_id === bulk.user)?.name
      message.success(`${person} es responsable de ${targets.length} ${targets.length === 1 ? 'sección' : 'secciones'} de ${bulk.area}`)
      setBulk({ area: undefined, user: undefined })
    } catch (error) {
      console.error('Error bulk assigning:', error)
      setCurrentRfp(rfp => ({ ...rfp, sections: previous }))
      message.error(apiError(error, 'No se pudo asignar el responsable'))
    }
  }

  const uploadProps = {
    accept: '.pdf,.docx',
    fileList,
    beforeUpload: (file) => {
      const isPdfOrDocx = file.type === 'application/pdf' ||
        file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

      if (!isPdfOrDocx) {
        message.error(`«${file.name}» no es PDF ni DOCX`)
        return Upload.LIST_IGNORE
      }

      if (file.size / 1024 / 1024 >= 25) {
        message.error(`«${file.name}» supera los 25 MB`)
        return Upload.LIST_IGNORE
      }

      setFileList(prev => [...prev, file])
      return false
    },
    onRemove: (file) => {
      setFileList(prev => prev.filter(f => f.uid !== file.uid))
    }
  }

  const filtersActive = Boolean(filters.viability || filters.decision || filters.search || filters.showArchived)
  const archivedCount = rfps.filter(isArchived).length

  const deadlineSortKey = (rfp) => {
    const d = rfp.deadlines?.deadline
    if (!d) return Number.MAX_SAFE_INTEGER
    const days = daysUntil(d)
    return days < 0 ? Number.MAX_SAFE_INTEGER - 1 - days : days
  }

  const filteredRfps = rfps
    .filter(rfp => {
      if (!filters.showArchived && isArchived(rfp)) return false
      if (filters.viability && rfp.viability !== filters.viability) return false
      if (filters.decision && (rfp.decision || 'pending') !== filters.decision) return false
      if (filters.search && !rfp.name.toLowerCase().includes(filters.search.toLowerCase())) return false
      return true
    })
    .sort((a, b) => (sortBy === 'deadline'
      ? deadlineSortKey(a) - deadlineSortKey(b)
      : new Date(b.created_at) - new Date(a.created_at)))

  const sectionsColumns = [
    {
      title: 'Sección',
      dataIndex: 'section_name',
      key: 'section_name',
      width: 360
    },
    {
      title: 'Área',
      dataIndex: 'area',
      key: 'area',
      width: 170,
      render: (area, record) => (
        <Select
          value={area}
          onChange={(value) => updateSection(record.id, 'area', value)}
          options={AREAS.map(a => ({ value: a, label: a }))}
          style={{ width: '100%' }}
          size="small"
          variant="borderless"
          className="rfp-inline-select"
          aria-label={`Área de «${record.section_name}»`}
        />
      )
    },
    {
      title: 'Prioridad',
      dataIndex: 'priority',
      key: 'priority',
      width: 100,
      render: (priority) => (
        <Tag color={priority === 'critical' ? 'error' : 'default'}>
          {priority === 'critical' ? 'Crítica' : 'Opcional'}
        </Tag>
      )
    },
    {
      title: 'Responsable',
      dataIndex: 'responsible_user_id',
      key: 'responsible_user_id',
      width: 190,
      render: (responsible, record) => (
        <Select
          value={responsible || undefined}
          onChange={(value) => updateSection(record.id, 'responsible_user_id', value ?? null)}
          options={team.map(u => ({ value: u.user_id, label: u.name }))}
          placeholder="Sin asignar"
          allowClear
          showSearch
          optionFilterProp="label"
          style={{ width: '100%' }}
          size="small"
          variant="borderless"
          className="rfp-inline-select"
          aria-label={`Responsable de «${record.section_name}»`}
        />
      )
    },
    {
      title: 'Estado',
      dataIndex: 'status',
      key: 'status',
      width: 140,
      render: (status, record) => (
        <Select
          value={status || 'pending'}
          onChange={(value) => updateSection(record.id, 'status', value)}
          options={SECTION_STATUS}
          style={{ width: '100%' }}
          size="small"
          variant="borderless"
          className="rfp-inline-select"
          aria-label={`Estado de «${record.section_name}»`}
        />
      )
    }
  ]

  // ========================================================================
  // RENDER: Lista de RFPs
  // ========================================================================
  if (!routeId) {
    return (
      <div className="rfp-analyzer">
        {modalContextHolder}
        {notifyContextHolder}
        <header className="rfp-header">
          <div>
            <h1>RFP Analyzer</h1>
            <p>Análisis automático de RFPs con IA para decisión go/no-go</p>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowNewRfpModal(true)}>
            Nueva RFP
          </Button>
        </header>

        <div className="rfp-filters" role="search">
          <Input
            className="rfp-filters-search"
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="Buscar por nombre"
            aria-label="Buscar RFP por nombre"
            allowClear
            value={filters.search}
            onChange={e => setFilters({ ...filters, search: e.target.value })}
          />
          <Select
            className="rfp-filters-select"
            placeholder="Viabilidad"
            aria-label="Filtrar por viabilidad"
            allowClear
            value={filters.viability}
            onChange={value => setFilters({ ...filters, viability: value })}
            options={Object.entries(VIABILITY_CONFIG).map(([value, c]) => ({ value, label: c.label }))}
          />
          <Select
            className="rfp-filters-select"
            placeholder="Decisión"
            aria-label="Filtrar por decisión"
            allowClear
            value={filters.decision}
            onChange={value => setFilters({ ...filters, decision: value })}
            options={Object.entries(DECISION_CONFIG).map(([value, c]) => ({ value, label: c.label }))}
          />
          {archivedCount > 0 && (
            <Checkbox
              className="rfp-filters-archived"
              checked={filters.showArchived}
              onChange={e => setFilters({ ...filters, showArchived: e.target.checked })}
            >
              Ver archivadas ({archivedCount})
            </Checkbox>
          )}
          <Select
            className="rfp-filters-select rfp-filters-sort"
            aria-label="Ordenar RFPs"
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: 'deadline', label: 'Entrega más próxima' },
              { value: 'created', label: 'Más recientes' }
            ]}
          />
        </div>

        {loading && rfps.length === 0 ? (
          <div className="rfp-loading">
            <Spin size="large" />
          </div>
        ) : filteredRfps.length === 0 ? (
          filtersActive ? (
            <Empty description="Ninguna RFP coincide con los filtros" className="rfp-empty">
              <Button onClick={() => setFilters(EMPTY_FILTERS)}>Quitar filtros</Button>
            </Empty>
          ) : (
            <Empty description="Todavía no has analizado ninguna RFP" className="rfp-empty">
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowNewRfpModal(true)}>
                Analizar la primera RFP
              </Button>
            </Empty>
          )
        ) : (
          <ul className="row-list" aria-label="RFPs analizadas">
            {filteredRfps.map(rfp => {
              const info = analysisSteps[rfp.id]
              const viability = VIABILITY_CONFIG[rfp.viability]
              const pending = !info && rfp.status === 'nueva'
              const archived = isArchived(rfp)
              const decision = rfp.decision || 'pending'

              return (
                <li
                  key={rfp.id}
                  className={`row-list-item rfp-row ${archived ? 'is-archived' : ''}`}
                  onClick={() => openRfp(rfp.id)}
                >
                  <span className="home-action-icon" aria-hidden="true">
                    <FileTextOutlined />
                  </span>

                  <div className="cell-stack rfp-row-main">
                    <span className="cell-title">{rfp.name}</span>
                    {info ? (
                      <AnalysisProgress info={info} now={now} />
                    ) : pending ? (
                      <span className="cell-sub">
                        <Tag color="warning">Sin analizar</Tag>
                        El análisis no terminó. Puedes lanzarlo de nuevo.
                      </span>
                    ) : (
                      <span className="cell-sub rfp-row-reason">
                        {archived && <Tag>Archivada</Tag>}
                        {viability && <Tag color={viability.tag}>Viabilidad {viability.label.toLowerCase()}</Tag>}
                        {decision !== 'pending' && (
                          <Tag color={DECISION_CONFIG[decision].tag} icon={DECISION_CONFIG[decision].icon}>
                            Decisión: {DECISION_CONFIG[decision].label}
                          </Tag>
                        )}
                        {rfp.viability_reason}
                      </span>
                    )}
                  </div>

                  <span className="cell-muted row-list-meta rfp-row-deadline">
                    {rfp.deadlines?.deadline ? (
                      <>
                        <span>Entrega {formatDate(rfp.deadlines.deadline)}</span>
                        <DeadlineTag date={rfp.deadlines.deadline} loud={decision === 'pending' && !archived} />
                      </>
                    ) : (
                      <span>Sin fecha de entrega</span>
                    )}
                  </span>

                  {pending ? (
                    <button
                      className="btn-default"
                      onClick={(e) => { e.stopPropagation(); runAnalysis(rfp.id, rfp.name) }}
                    >
                      <ReloadOutlined aria-hidden="true" /> Analizar
                    </button>
                  ) : (
                    <button
                      className="btn-default"
                      onClick={(e) => { e.stopPropagation(); openRfp(rfp.id) }}
                    >
                      Abrir
                    </button>
                  )}

                  <Dropdown
                    trigger={['click']}
                    placement="bottomRight"
                    menu={{
                      onClick: ({ key, domEvent }) => {
                        domEvent.stopPropagation()
                        if (key === 'reanalyze') confirmReanalyze(rfp)
                        if (key === 'archive') setArchived(rfp, !archived)
                        if (key === 'delete') deleteRfp(rfp)
                      },
                      items: [
                        { key: 'reanalyze', icon: <ReloadOutlined />, label: 'Reanalizar', disabled: Boolean(info) },
                        {
                          key: 'archive',
                          icon: archived ? <RollbackOutlined /> : <ContainerOutlined />,
                          label: archived ? 'Reactivar' : 'Archivar'
                        },
                        { type: 'divider' },
                        { key: 'delete', icon: <DeleteOutlined />, label: 'Eliminar', danger: true, disabled: Boolean(info) }
                      ]
                    }}
                  >
                    <Button
                      type="text"
                      size="small"
                      icon={<MoreOutlined />}
                      aria-label={`Acciones: ${rfp.name}`}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </Dropdown>
                </li>
              )
            })}
          </ul>
        )}

        <Modal
          title="Nueva RFP"
          open={showNewRfpModal}
          onCancel={closeNewRfpModal}
          footer={[
            <Button key="cancel" onClick={closeNewRfpModal} disabled={uploading}>
              Cancelar
            </Button>,
            <Button
              key="submit"
              type="primary"
              loading={uploading}
              onClick={handleUpload}
              disabled={!rfpName.trim() || fileList.length === 0}
            >
              Subir y analizar
            </Button>
          ]}
          width={600}
        >
          <div className="rfp-new-form">
            <label className="rfp-field">
              <span className="rfp-label">Nombre de la RFP</span>
              <Input
                placeholder="Ej.: 2026.11 - VWFS facturación electrónica"
                value={rfpName}
                onChange={e => setRfpName(e.target.value)}
                disabled={uploading}
                onPressEnter={handleUpload}
                autoFocus
              />
            </label>

            <Dragger {...uploadProps} disabled={uploading}>
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">Haz clic o arrastra el pliego aquí</p>
              <p className="ant-upload-hint">PDF o DOCX, hasta 25 MB por archivo</p>
            </Dragger>

            <p className="rfp-new-hint">
              El análisis tarda entre uno y dos minutos. Puedes seguir trabajando: el progreso se ve en la lista
              y en la propia RFP, y te avisaremos al terminar. Si cierras la pestaña, se retomará al volver.
            </p>
          </div>
        </Modal>
      </div>
    )
  }

  // ========================================================================
  // RENDER: Detalle de RFP
  // ========================================================================
  if (!currentRfp || currentRfp.id !== routeId) {
    return (
      <div className="rfp-analyzer">
        {notifyContextHolder}
        <div className="rfp-loading">
          <Spin size="large" />
        </div>
      </div>
    )
  }

  const viability = VIABILITY_CONFIG[currentRfp.viability]
  const deadline = currentRfp.deadlines?.deadline
  const milestones = currentRfp.deadlines?.milestones || []
  const reqSummary = currentRfp.requirements_summary
  const scoring = currentRfp.scoring
  const decision = currentRfp.decision || 'pending'
  const archived = isArchived(currentRfp)
  const runningInfo = analysisSteps[currentRfp.id]
  const risks = [...(currentRfp.risks || [])].sort(
    (a, b) => (SEVERITY_CONFIG[a.severity]?.order ?? 3) - (SEVERITY_CONFIG[b.severity]?.order ?? 3)
  )
  const highRisks = risks.filter(r => r.severity === 'high').length
  const sectionAreas = [...new Set((currentRfp.sections || []).map(s => s.area))]
  const bulkCount = (currentRfp.sections || []).filter(s => s.area === bulk.area).length
  const hasScore = scoring?.score_total != null
  const suggestion = suggestDecision(currentRfp)
  const evidence = [
    viability && `IA: viabilidad ${viability.label.toLowerCase()}`,
    hasScore && `puntuación ${Math.round(scoring.score_total)} (${SCORE_RECOMMENDATION[scoring.recommendation]})`,
    highRisks > 0 && `${highRisks} ${highRisks === 1 ? 'riesgo alto' : 'riesgos altos'}`
  ].filter(Boolean)
  const draftContradicts = decisionDraft ? contradictsEvidence(currentRfp, decisionDraft.decision) : false
  const draftReasonMissing = draftContradicts && !decisionDraft?.reason?.trim()

  return (
    <div className="rfp-analyzer">
      {modalContextHolder}
      {notifyContextHolder}
      <header className="rfp-header">
        <div className="rfp-detail-title">
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/rfp-analyzer')}>
            Volver
          </Button>
          <div>
            <h1>{currentRfp.name}</h1>
            <div className="rfp-detail-tags">
              {archived && <Tag>Archivada</Tag>}
              <RFPTags rfpId={currentRfp.id} currentTags={currentTags} onTagsChange={setCurrentTags} />
            </div>
          </div>
        </div>
        <Button
          icon={archived ? <RollbackOutlined /> : <ContainerOutlined />}
          onClick={() => setArchived(currentRfp, !archived)}
        >
          {archived ? 'Reactivar' : 'Archivar'}
        </Button>
      </header>

      <div className="rfp-content">
        <section
          className={`rfp-decision-band ${viability ? `viability-${currentRfp.viability}` : ''}`}
          aria-labelledby="rfp-verdict-title"
        >
          <div className="rfp-band-top">
            <div className="rfp-band-verdict">
              <h2 id="rfp-verdict-title">
                {viability && <span className="viability-icon" aria-hidden="true">{viability.icon}</span>}
                {runningInfo ? 'Analizando…' : viability ? `Viabilidad ${viability.label.toLowerCase()}` : 'Sin analizar'}
              </h2>
              {viability && currentRfp.viability_reason && !runningInfo && (
                <button
                  type="button"
                  className="rfp-band-toggle"
                  aria-expanded={showReason}
                  aria-controls="rfp-viability-reason"
                  onClick={() => setShowReason(v => !v)}
                >
                  {showReason ? 'Ocultar justificación' : 'Ver justificación'}
                </button>
              )}
            </div>
            {viability && !runningInfo && (
              <Button
                icon={<FileWordOutlined />}
                loading={generating === 'viability'}
                disabled={Boolean(generating)}
                onClick={() => generateDocument('viability')}
              >
                Informe de viabilidad
              </Button>
            )}
          </div>

          {runningInfo && <AnalysisProgress info={runningInfo} now={now} />}
          {!viability && !runningInfo && (
            <p className="rfp-band-reason">
              Esta RFP todavía no tiene análisis.{' '}
              <button type="button" className="rfp-band-link" onClick={() => runAnalysis(currentRfp.id, currentRfp.name)}>
                Analizar ahora
              </button>
            </p>
          )}
          {showReason && viability && !runningInfo && (
            <p id="rfp-viability-reason" className="rfp-band-reason">{currentRfp.viability_reason}</p>
          )}

          {viability && !runningInfo && (
            <dl className="rfp-band-facts">
              <div>
                <dt>Entrega</dt>
                <dd>
                  {deadline ? (
                    <>{formatDate(deadline)} <DeadlineTag date={deadline} loud={decision === 'pending' && !archived} /></>
                  ) : 'Sin fecha'}
                </dd>
              </div>
              <div>
                <dt>Nativos en Therefore™</dt>
                <dd>{reqSummary?.total ? `${reqSummary.nativo} de ${reqSummary.total}` : '—'}</dd>
              </div>
              <div>
                <dt>Requieren desarrollo</dt>
                <dd>{reqSummary?.total ? reqSummary.desarrollo : '—'}</dd>
              </div>
              <div>
                <dt>Puntuación del equipo</dt>
                <dd>
                  <button type="button" className="rfp-band-link" onClick={() => setActiveTab('scoring')}>
                    {hasScore
                      ? `${Math.round(scoring.score_total)} · ${SCORE_RECOMMENDATION[scoring.recommendation]}`
                      : 'Puntuar'}
                  </button>
                </dd>
              </div>
            </dl>
          )}

          {viability && !runningInfo && (
            <div className="rfp-band-decision">
              <span id="rfp-decision-label" className="rfp-band-decision-label">Decisión</span>
              <Segmented
                aria-labelledby="rfp-decision-label"
                value={decision}
                onChange={(value) => {
                  if (value === 'pending') retractDecision()
                  else setDecisionDraft({ decision: value, reason: '' })
                }}
                options={Object.entries(DECISION_CONFIG).map(([value, c]) => ({ value, label: c.label }))}
              />
              {decision === 'pending' && suggestion && (
                <span className="rfp-band-decision-hint">
                  Sugerencia: <strong>{DECISION_CONFIG[suggestion].label}</strong> ({evidence.join(' · ')})
                </span>
              )}
              {decision !== 'pending' && (
                <span className="rfp-band-decision-meta">
                  {currentRfp.decision_reason ? `«${currentRfp.decision_reason}»` : 'Sin motivo'}
                  {currentRfp.decision_date && ` · ${formatDate(currentRfp.decision_date)}`}
                  <Button
                    type="link"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => setDecisionDraft({ decision, reason: currentRfp.decision_reason || '' })}
                  >
                    Editar motivo
                  </Button>
                </span>
              )}
            </div>
          )}
        </section>

        <Tabs
          className="rfp-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'overview',
              label: <span><FileTextOutlined /> Resumen</span>,
              children: (
                <div className="rfp-tab-stack">
                  {(currentRfp.summary || currentRfp.client_name) && (
                    <Card title="Resumen del pliego">
                      {currentRfp.client_name && <p className="rfp-client"><strong>Cliente:</strong> {currentRfp.client_name}</p>}
                      {currentRfp.summary && <p className="rfp-prose">{currentRfp.summary}</p>}
                    </Card>
                  )}

                  {(deadline || milestones.length > 0) && (
                    <Card title="Plazos críticos">
                      {deadline && (
                        <p className="rfp-deadline">
                          <strong>Entrega de la propuesta:</strong>{' '}
                          {formatDate(deadline, { day: 'numeric', month: 'long', year: 'numeric' })}
                          <DeadlineTag date={deadline} loud={decision === 'pending' && !archived} />
                        </p>
                      )}
                      {milestones.length > 0 && (
                        <Timeline
                          items={milestones.map(m => ({
                            children: (
                              <div>
                                <strong>{formatDate(m.date)}</strong>
                                <div className="cell-muted rfp-prose">{m.description}</div>
                              </div>
                            )
                          }))}
                        />
                      )}
                    </Card>
                  )}

                  {!currentRfp.summary && !deadline && milestones.length === 0 && (
                    <Empty description="El análisis no extrajo resumen ni plazos" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </div>
              )
            },
            {
              key: 'requirements',
              label: <span><UnorderedListOutlined /> Requisitos{reqSummary?.total ? ` (${reqSummary.total})` : ''}</span>,
              children: (
                <RFPRequirements
                  rfpId={currentRfp.id}
                  onSummaryChange={(summary) => setCurrentRfp(rfp => ({ ...rfp, requirements_summary: summary }))}
                />
              )
            },
            {
              key: 'risks',
              label: <span><WarningOutlined /> Riesgos{highRisks ? ` (${highRisks} ${highRisks === 1 ? 'alto' : 'altos'})` : ''}</span>,
              children: risks.length > 0 ? (
                <Card>
                  <ul className="rfp-risk-list">
                    {risks.map((risk, i) => {
                      const sev = SEVERITY_CONFIG[risk.severity] || SEVERITY_CONFIG.low
                      return (
                        <li key={i} className="rfp-risk-item">
                          <div className="rfp-risk-title">
                            <Tag color={sev.tag}>Riesgo {sev.label.toLowerCase()}</Tag>
                            <strong>{risk.risk}</strong>
                          </div>
                          <p className="cell-muted rfp-prose">{risk.description}</p>
                        </li>
                      )
                    })}
                  </ul>
                </Card>
              ) : (
                <Empty description="El análisis no identificó riesgos" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )
            },
            {
              key: 'sections',
              label: <span><TeamOutlined /> Reparto de trabajo</span>,
              children: currentRfp.sections?.length > 0 ? (
                <Card>
                  <div className="rfp-sections-toolbar">
                    <div className="rfp-bulk" role="group" aria-labelledby="rfp-bulk-label">
                      <span id="rfp-bulk-label" className="rfp-label">Asignar responsable por área</span>
                      <Select
                        placeholder="Área"
                        aria-label="Área a asignar"
                        value={bulk.area}
                        onChange={(area) => setBulk(b => ({ ...b, area }))}
                        options={sectionAreas.map(a => ({ value: a, label: a }))}
                        style={{ width: 190 }}
                      />
                      <Select
                        placeholder="Persona"
                        aria-label="Persona responsable"
                        value={bulk.user}
                        onChange={(user) => setBulk(b => ({ ...b, user }))}
                        options={team.map(u => ({ value: u.user_id, label: u.name }))}
                        showSearch
                        optionFilterProp="label"
                        style={{ width: 200 }}
                      />
                      <Button onClick={bulkAssign} disabled={!bulk.area || !bulk.user}>
                        {bulk.area ? `Asignar a ${bulkCount} ${bulkCount === 1 ? 'sección' : 'secciones'}` : 'Asignar'}
                      </Button>
                    </div>
                    <Button
                      icon={<FileWordOutlined />}
                      loading={generating === 'tasks'}
                      disabled={Boolean(generating)}
                      onClick={() => generateDocument('tasks')}
                    >
                      Plan de reparto (.docx)
                    </Button>
                  </div>
                  <Table
                    columns={sectionsColumns}
                    dataSource={currentRfp.sections}
                    rowKey="id"
                    pagination={false}
                    size="small"
                    scroll={{ x: 960 }}
                  />
                </Card>
              ) : (
                <Empty description="El análisis no generó reparto de trabajo" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )
            },
            {
              key: 'scoring',
              label: <span><TrophyOutlined /> Puntuación</span>,
              children: (
                <RFPScoring
                  rfpId={currentRfp.id}
                  viability={currentRfp.viability}
                  onSaved={(saved) => setCurrentRfp(rfp => ({ ...rfp, scoring: saved }))}
                />
              )
            }
          ]}
        />
      </div>

      <Modal
        title={decisionDraft ? `Registrar decisión: ${DECISION_CONFIG[decisionDraft.decision].label}` : ''}
        open={Boolean(decisionDraft)}
        onCancel={() => setDecisionDraft(null)}
        onOk={() => saveDecision(decisionDraft)}
        okText="Guardar decisión"
        okButtonProps={{ disabled: draftReasonMissing }}
        cancelText="Cancelar"
        destroyOnHidden
      >
        {decisionDraft && (
          <div className="rfp-decision-modal">
            <dl className="rfp-decision-evidence">
              <div>
                <dt>Viabilidad según la IA</dt>
                <dd>{viability ? viability.label : '—'}</dd>
              </div>
              <div>
                <dt>Puntuación del equipo</dt>
                <dd>{hasScore ? `${Math.round(scoring.score_total)} · ${SCORE_RECOMMENDATION[scoring.recommendation]}` : 'Sin puntuar'}</dd>
              </div>
              <div>
                <dt>Riesgos altos</dt>
                <dd>{highRisks}</dd>
              </div>
              <div>
                <dt>Entrega</dt>
                <dd>{deadline ? formatDate(deadline) : 'Sin fecha'}</dd>
              </div>
            </dl>

            {draftContradicts && (
              <Alert
                type="warning"
                showIcon
                message={`Esta decisión va en contra de la evidencia (${evidence.join(' · ')}).`}
                description="Explica el motivo para que el resto del equipo entienda por qué."
              />
            )}

            <label className="rfp-field">
              <span className="rfp-label">Motivo {draftContradicts ? '(obligatorio)' : '(opcional)'}</span>
              <Input.TextArea
                value={decisionDraft.reason}
                onChange={e => setDecisionDraft(d => ({ ...d, reason: e.target.value }))}
                placeholder={decisionDraft.decision === 'go'
                  ? 'Ej.: encaja con Therefore™ y tenemos referencias similares'
                  : 'Ej.: requiere un motor de facturación electrónica que no cubrimos'}
                autoSize={{ minRows: 3, maxRows: 6 }}
                aria-required={draftContradicts}
                autoFocus
              />
            </label>
          </div>
        )}
      </Modal>
    </div>
  )
}
