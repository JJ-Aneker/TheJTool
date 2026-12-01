// src/views/RFPAnalyzer.jsx
// Análisis automático de RFPs con IA para decisión go/no-go
import { useState, useEffect } from 'react'
import { Upload, Card, Tag, Button, Timeline, Select, Input, Table, Spin, Dropdown, Empty, Progress, Tabs, Modal } from 'antd'
import {
  InboxOutlined, FileTextOutlined, CheckCircleOutlined, ClockCircleOutlined,
  ExclamationCircleOutlined, PlusOutlined, ArrowLeftOutlined, FileWordOutlined,
  DeleteOutlined, TrophyOutlined, MoreOutlined, UnorderedListOutlined,
  WarningOutlined, TeamOutlined, LoadingOutlined, ReloadOutlined, DownOutlined,
  CheckCircleFilled, MinusCircleFilled, CloseCircleFilled
} from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'
import RFPTags from '../components/RFPTags'
import RFPScoring from '../components/RFPScoring'
import RFPRequirements from '../components/RFPRequirements'
import '../styles/rfp-analyzer.css'

const { Dragger } = Upload

const STATUS_CONFIG = {
  nueva: { label: 'Nueva', color: 'blue', icon: <FileTextOutlined /> },
  analizada: { label: 'Analizada', color: 'green', icon: <CheckCircleOutlined /> },
  revisada: { label: 'Revisada', color: 'purple', icon: <CheckCircleOutlined /> },
  en_decision: { label: 'En decisión', color: 'orange', icon: <ClockCircleOutlined /> },
  archivada: { label: 'Archivada', color: 'default', icon: <ExclamationCircleOutlined /> }
}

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
  viability: { label: 'Paso 2 de 3 · Extrayendo texto y analizando viabilidad', percent: 33 },
  requirements: { label: 'Paso 3 de 3 · Extrayendo requisitos', percent: 66 }
}

const EMPTY_FILTERS = { viability: undefined, status: undefined, search: '' }

const apiError = (error, fallback) => {
  if (error.code === 'ECONNABORTED') return `${fallback}: el servidor tardó demasiado. Inténtalo de nuevo en unos minutos.`
  return `${fallback}: ${error.response?.data?.error || error.message}`
}

const authHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.')
  return { Authorization: `Bearer ${session.access_token}` }
}

const daysUntil = (date) => Math.ceil((new Date(date) - new Date()) / (1000 * 60 * 60 * 24))

export default function RFPAnalyzer() {
  const [modal, modalContextHolder] = Modal.useModal()
  const [rfps, setRfps] = useState([])
  const [currentRfp, setCurrentRfp] = useState(null)
  const [currentTags, setCurrentTags] = useState([])
  const [team, setTeam] = useState([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [analysisSteps, setAnalysisSteps] = useState({})
  const [generating, setGenerating] = useState(null)
  const [fileList, setFileList] = useState([])
  const [rfpName, setRfpName] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [showNewRfpModal, setShowNewRfpModal] = useState(false)

  useEffect(() => {
    loadRfps()
    loadTeam()
  }, [])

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

  const setStep = (rfpId, step) => {
    setAnalysisSteps(prev => {
      const next = { ...prev }
      if (step) next[rfpId] = step
      else delete next[rfpId]
      return next
    })
  }

  const runAnalysis = async (rfpId, rfpLabel) => {
    try {
      const headers = await authHeaders()

      setStep(rfpId, 'viability')
      await axios.post(`/api/analyze-rfp/${rfpId}/process`, {}, { headers, timeout: 290000 })

      setStep(rfpId, 'requirements')
      await axios.post(`/api/analyze-rfp/${rfpId}/process-requirements`, {}, { headers, timeout: 290000 })

      message.success(`Análisis de «${rfpLabel}» completado`)
    } catch (error) {
      console.error('Error analyzing RFP:', error)
      message.error(apiError(error, `El análisis de «${rfpLabel}» falló`) + ' Puedes reintentarlo desde la lista.')
    } finally {
      setStep(rfpId, null)
      await loadRfps()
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
    } finally {
      setLoading(false)
    }
  }

  const updateStatus = async (rfpId, newStatus) => {
    try {
      await axios.patch(`/api/rfp-status/${rfpId}`, { status: newStatus }, { headers: await authHeaders() })
      message.success('Estado actualizado')
      setRfps(prev => prev.map(r => (r.id === rfpId ? { ...r, status: newStatus } : r)))
      if (currentRfp?.id === rfpId) setCurrentRfp({ ...currentRfp, status: newStatus })
    } catch (error) {
      console.error('Error updating status:', error)
      message.error(apiError(error, 'No se pudo cambiar el estado'))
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
      link.href = url
      link.download = type === 'viability'
        ? `Informe_Viabilidad_${currentRfp.name}.docx`
        : `Plan_Reparto_Tareas_${currentRfp.name}.docx`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)

      message.success('Documento descargado')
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

  const filtersActive = Boolean(filters.viability || filters.status || filters.search)

  const filteredRfps = rfps.filter(rfp => {
    if (filters.viability && rfp.viability !== filters.viability) return false
    if (filters.status && rfp.status !== filters.status) return false
    if (filters.search && !rfp.name.toLowerCase().includes(filters.search.toLowerCase())) return false
    return true
  })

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
          aria-label={`Estado de «${record.section_name}»`}
        />
      )
    }
  ]

  // ========================================================================
  // RENDER: Lista de RFPs
  // ========================================================================
  if (!currentRfp) {
    return (
      <div className="rfp-analyzer">
        {modalContextHolder}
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
          <Input.Search
            className="rfp-filters-search"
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
            placeholder="Estado"
            aria-label="Filtrar por estado"
            allowClear
            value={filters.status}
            onChange={value => setFilters({ ...filters, status: value })}
            options={Object.entries(STATUS_CONFIG).map(([value, c]) => ({ value, label: c.label }))}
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
              const step = analysisSteps[rfp.id]
              const viability = VIABILITY_CONFIG[rfp.viability]
              const pending = !step && rfp.status === 'nueva'

              return (
                <li key={rfp.id} className="row-list-item">
                  <span className="home-action-icon" aria-hidden="true">
                    <FileTextOutlined />
                  </span>

                  <div className="cell-stack rfp-row-main">
                    <span className="cell-title">{rfp.name}</span>
                    {step ? (
                      <div className="rfp-row-progress" role="status" aria-live="polite">
                        <span className="rfp-row-progress-label">
                          <LoadingOutlined aria-hidden="true" /> {ANALYSIS_STEPS[step].label}
                        </span>
                        <Progress percent={ANALYSIS_STEPS[step].percent} size="small" showInfo={false} />
                      </div>
                    ) : pending ? (
                      <span className="cell-sub">
                        <Tag color="warning">Sin analizar</Tag>
                        El análisis no terminó. Puedes lanzarlo de nuevo.
                      </span>
                    ) : (
                      <span className="cell-sub rfp-row-reason">
                        {viability && <Tag color={viability.tag}>Viabilidad {viability.label.toLowerCase()}</Tag>}
                        {rfp.viability_reason}
                      </span>
                    )}
                  </div>

                  <span className="cell-muted row-list-meta">
                    {new Date(rfp.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>

                  {pending ? (
                    <button className="btn-default" onClick={() => runAnalysis(rfp.id, rfp.name)}>
                      <ReloadOutlined aria-hidden="true" /> Analizar
                    </button>
                  ) : (
                    <button className="btn-default" onClick={() => loadRfpDetail(rfp.id)} disabled={Boolean(step)}>
                      Abrir
                    </button>
                  )}

                  <Dropdown
                    trigger={['click']}
                    placement="bottomRight"
                    menu={{
                      items: [
                        {
                          key: 'reanalyze',
                          icon: <ReloadOutlined />,
                          label: 'Reanalizar',
                          disabled: Boolean(step),
                          onClick: () => confirmReanalyze(rfp)
                        },
                        { type: 'divider' },
                        {
                          key: 'delete',
                          icon: <DeleteOutlined />,
                          label: 'Eliminar',
                          danger: true,
                          disabled: Boolean(step),
                          onClick: () => deleteRfp(rfp)
                        }
                      ]
                    }}
                  >
                    <Button type="text" size="small" icon={<MoreOutlined />} aria-label={`Acciones: ${rfp.name}`} />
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
              El análisis tarda entre uno y dos minutos y sigue en segundo plano: verás el progreso en la lista.
            </p>
          </div>
        </Modal>
      </div>
    )
  }

  // ========================================================================
  // RENDER: Detalle de RFP
  // ========================================================================
  const viability = VIABILITY_CONFIG[currentRfp.viability]
  const deadline = currentRfp.deadlines?.deadline
  const milestones = currentRfp.deadlines?.milestones || []
  const deadlineDays = deadline ? daysUntil(deadline) : null

  return (
    <div className="rfp-analyzer">
      {modalContextHolder}
      <header className="rfp-header">
        <div className="rfp-detail-title">
          <Button icon={<ArrowLeftOutlined />} onClick={() => setCurrentRfp(null)}>
            Volver
          </Button>
          <div>
            <h1>{currentRfp.name}</h1>
            <div className="rfp-detail-tags">
              <RFPTags rfpId={currentRfp.id} currentTags={currentTags} onTagsChange={setCurrentTags} />
            </div>
          </div>
        </div>
        <Dropdown
          trigger={['click']}
          menu={{
            selectedKeys: [currentRfp.status],
            items: Object.keys(STATUS_CONFIG).map(key => ({
              key,
              label: STATUS_CONFIG[key].label,
              icon: STATUS_CONFIG[key].icon,
              onClick: () => updateStatus(currentRfp.id, key)
            }))
          }}
        >
          <Button aria-label={`Estado: ${STATUS_CONFIG[currentRfp.status]?.label}. Cambiar estado`}>
            Estado: <Tag color={STATUS_CONFIG[currentRfp.status]?.color}>{STATUS_CONFIG[currentRfp.status]?.label}</Tag>
            <DownOutlined aria-hidden="true" />
          </Button>
        </Dropdown>
      </header>

      <div className="rfp-content">
        {viability ? (
          <section className={`viability-card viability-${currentRfp.viability}`} aria-labelledby="rfp-viability-title">
            <h2 id="rfp-viability-title">
              <span className="viability-icon" aria-hidden="true">{viability.icon}</span>
              Viabilidad {viability.label.toLowerCase()}
            </h2>
            <p>{currentRfp.viability_reason}</p>
          </section>
        ) : (
          <section className="viability-card" aria-labelledby="rfp-viability-title">
            <h2 id="rfp-viability-title">Sin analizar</h2>
            <p>Esta RFP todavía no tiene análisis. Lánzalo desde «Reanalizar» en la lista.</p>
          </section>
        )}

        <Tabs
          className="rfp-tabs"
          defaultActiveKey="overview"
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
                          {new Date(deadline).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
                          {deadlineDays < 0 ? (
                            <Tag color="default">Vencido</Tag>
                          ) : (
                            <Tag color={deadlineDays <= 7 ? 'error' : 'processing'}>
                              {deadlineDays === 0 ? 'Hoy' : `Quedan ${deadlineDays} ${deadlineDays === 1 ? 'día' : 'días'}`}
                            </Tag>
                          )}
                        </p>
                      )}
                      {milestones.length > 0 && (
                        <Timeline
                          items={milestones.map(m => ({
                            children: (
                              <div>
                                <strong>{new Date(m.date).toLocaleDateString('es-ES')}</strong>
                                <div className="cell-muted">{m.description}</div>
                              </div>
                            )
                          }))}
                        />
                      )}
                    </Card>
                  )}

                  <Card title="Generar documentos">
                    <div className="rfp-doc-actions">
                      <Button
                        type="primary"
                        icon={<FileWordOutlined />}
                        loading={generating === 'viability'}
                        disabled={Boolean(generating)}
                        onClick={() => generateDocument('viability')}
                      >
                        Informe de viabilidad (.docx)
                      </Button>
                      <Button
                        icon={<FileWordOutlined />}
                        loading={generating === 'tasks'}
                        disabled={Boolean(generating)}
                        onClick={() => generateDocument('tasks')}
                      >
                        Plan de reparto de tareas (.docx)
                      </Button>
                    </div>
                  </Card>
                </div>
              )
            },
            {
              key: 'requirements',
              label: <span><UnorderedListOutlined /> Requisitos</span>,
              children: <RFPRequirements rfpId={currentRfp.id} />
            },
            {
              key: 'risks',
              label: <span><WarningOutlined /> Riesgos</span>,
              children: currentRfp.risks?.length > 0 ? (
                <Card>
                  <Timeline
                    items={currentRfp.risks.map(risk => ({
                      color: risk.severity === 'high' ? 'red' : risk.severity === 'medium' ? 'orange' : 'gray',
                      children: (
                        <div>
                          <strong>{risk.risk}</strong>
                          <div className="cell-muted rfp-prose">{risk.description}</div>
                        </div>
                      )
                    }))}
                  />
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
              label: <span><TrophyOutlined /> Scoring</span>,
              children: <RFPScoring rfpId={currentRfp.id} />
            }
          ]}
        />
      </div>
    </div>
  )
}
