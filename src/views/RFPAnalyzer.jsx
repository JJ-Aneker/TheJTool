// src/views/RFPAnalyzer.jsx
// Análisis automático de RFPs con IA para decisión go/no-go
import { useState, useEffect } from 'react'
import { Upload, Card, Tag, Button, Timeline, Select, Input, Table, Spin, Dropdown, message as antdMessage, Empty, Progress, Tabs, Modal } from 'antd'
import {
  InboxOutlined, FileTextOutlined, DownloadOutlined, CheckCircleOutlined,
  ClockCircleOutlined, ExclamationCircleOutlined, FilterOutlined,
  SearchOutlined, PlusOutlined, ArrowLeftOutlined, FileWordOutlined,
  FilePdfOutlined, LoadingOutlined, DeleteOutlined, TrophyOutlined,
  BellOutlined, MoreOutlined, UnorderedListOutlined, WarningOutlined, TeamOutlined
} from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'
import RFPTags from '../components/RFPTags'
import RFPScoring from '../components/RFPScoring'
import RFPRequirements from '../components/RFPRequirements'
import '../styles/rfp-analyzer.css'

const { Dragger } = Upload
const { Search } = Input

const STATUS_CONFIG = {
  nueva: { label: 'Nueva', color: 'blue', icon: <FileTextOutlined /> },
  analizada: { label: 'Analizada', color: 'green', icon: <CheckCircleOutlined /> },
  revisada: { label: 'Revisada', color: 'purple', icon: <CheckCircleOutlined /> },
  en_decision: { label: 'En decisión', color: 'orange', icon: <ClockCircleOutlined /> },
  archivada: { label: 'Archivada', color: 'default', icon: <ExclamationCircleOutlined /> }
}

const VIABILITY_CONFIG = {
  alta: { label: 'Alta', color: '#10b981', icon: '✓' },
  media: { label: 'Media', color: '#f59e0b', icon: '~' },
  baja: { label: 'Baja', color: '#ef4444', icon: '✗' }
}

export default function RFPAnalyzer() {
  const [modal, modalContextHolder] = Modal.useModal()
  const [rfps, setRfps] = useState([])
  const [currentRfp, setCurrentRfp] = useState(null)
  const [currentTags, setCurrentTags] = useState([])
  const [loading, setLoading] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState(0)
  const [dashboardStats, setDashboardStats] = useState(null)
  const [fileList, setFileList] = useState([])
  const [rfpName, setRfpName] = useState('')
  const [filters, setFilters] = useState({ viability: null, status: null, search: '' })
  const [showNewRfpModal, setShowNewRfpModal] = useState(false)

  useEffect(() => {
    loadRfps()
    loadDashboard()
  }, [])

  const loadRfps = async () => {
    try {
      setLoading(true)
      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        message.error('No estás autenticado')
        setLoading(false)
        return
      }

      const response = await axios.get(
        '/api/analyze-rfp',
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`
          },
          timeout: 15000 // 15 segundos timeout
        }
      )

      setRfps(response.data || [])
    } catch (error) {
      console.error('Error loading RFPs:', error)
      if (error.code === 'ECONNABORTED') {
        message.error('Timeout: La carga de RFPs está tardando demasiado')
      } else {
        message.error('Error al cargar las RFPs: ' + (error.response?.data?.error || error.message))
      }
      setRfps([]) // Set empty array on error
    } finally {
      setLoading(false)
    }
  }

  const loadDashboard = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        console.warn('No session for dashboard')
        return
      }

      const response = await axios.get(
        '/api/rfp-dashboard',
        {
          headers: { Authorization: `Bearer ${session.access_token}` },
          timeout: 15000 // 15 segundos timeout
        }
      )
      setDashboardStats(response.data)
    } catch (error) {
      console.error('Error loading dashboard:', error)
      // Don't show error message - dashboard is optional
      setDashboardStats({
        stats: {},
        upcomingDeadlines: []
      })
    }
  }

  const handleAnalyze = async () => {
    if (!rfpName.trim()) {
      message.error('Escribe un nombre para esta RFP')
      return
    }

    if (fileList.length === 0) {
      message.error('Sube al menos un archivo PDF o DOCX')
      return
    }

    let rfpId = null

    try {
      setAnalyzing(true)
      setAnalysisProgress(0)
      const { data: { session } } = await supabase.auth.getSession()

      const formData = new FormData()
      formData.append('name', rfpName)
      fileList.forEach(file => formData.append('files', file))

      // STEP 1: Upload file (fast, <2s)
      message.info('Subiendo documento...')
      const uploadResponse = await axios.post(
        '/api/analyze-rfp',
        formData,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'multipart/form-data'
          },
          timeout: 30000
        }
      )

      rfpId = uploadResponse.data.id
      setAnalysisProgress(20)
      setFileList([])
      setRfpName('')
      setShowNewRfpModal(false)
      await loadRfps()

      // STEP 2: Analyze viability (medium, ~8-15s)
      message.info('Extrayendo texto y analizando viabilidad...')
      await axios.post(
        `/api/analyze-rfp/${rfpId}/process`,
        {},
        {
          headers: { Authorization: `Bearer ${session.access_token}` },
          timeout: 290000
        }
      )

      setAnalysisProgress(60)

      // STEP 3: Extract requirements (slow, ~15-25s)
      message.info('Extrayendo requisitos...')
      await axios.post(
        `/api/analyze-rfp/${rfpId}/process-requirements`,
        {},
        {
          headers: { Authorization: `Bearer ${session.access_token}` },
          timeout: 290000
        }
      )

      setAnalysisProgress(100)
      message.success('Análisis completado')

      // Reload data
      await loadRfps()
      await loadDashboard()

      // Load detail
      const detailResponse = await axios.get(
        `/api/analyze-rfp/${rfpId}`,
        {
          headers: { Authorization: `Bearer ${session.access_token}` }
        }
      )
      setCurrentRfp(detailResponse.data)

    } catch (error) {
      console.error('Error analyzing RFP:', error)

      // Show specific error
      if (error.code === 'ECONNABORTED') {
        message.error('Timeout: La operación tardó demasiado. Revisa el RFP más tarde.')
      } else {
        message.error('Error: ' + (error.response?.data?.error || error.message))
      }

      if (rfpId) await loadRfps()
    } finally {
      setAnalyzing(false)
      setAnalysisProgress(0)
    }
  }

  const loadRfpDetail = async (rfpId) => {
    try {
      setLoading(true)
      const { data: { session } } = await supabase.auth.getSession()

      const response = await axios.get(
        `/api/analyze-rfp/${rfpId}`,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`
          }
        }
      )

      setCurrentRfp(response.data)
      setCurrentTags(response.data.tags || [])
    } catch (error) {
      console.error('Error loading RFP:', error)
      message.error('Error al cargar el detalle de la RFP')
    } finally {
      setLoading(false)
    }
  }

  const updateStatus = async (rfpId, newStatus) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()

      await axios.patch(
        `/api/rfp-status/${rfpId}`,
        { status: newStatus },
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`
          }
        }
      )

      message.success('Estado actualizado')
      await loadRfps()
      await loadDashboard()
      if (currentRfp?.id === rfpId) {
        setCurrentRfp({ ...currentRfp, status: newStatus })
      }
    } catch (error) {
      console.error('Error updating status:', error)
      message.error('Error al actualizar el estado')
    }
  }

  const generateDocument = async (type) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const endpoint = type === 'viability'
        ? `/api/rfp-generate-viability/${currentRfp.id}`
        : `/api/rfp-generate-tasks/${currentRfp.id}`

      const response = await axios.post(
        endpoint,
        {},
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`
          },
          responseType: 'blob'
        }
      )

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

      message.success('Documento generado y descargado')
    } catch (error) {
      console.error('Error generating document:', error)
      message.error('Error al generar el documento')
    }
  }

  const uploadProps = {
    accept: '.pdf,.docx',
    fileList,
    beforeUpload: (file) => {
      const isPdfOrDocx = file.type === 'application/pdf' ||
                          file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

      if (!isPdfOrDocx) {
        message.error('Solo se permiten archivos PDF o DOCX')
        return false
      }

      const isLt25M = file.size / 1024 / 1024 < 25
      if (!isLt25M) {
        message.error('El archivo debe ser menor a 25MB')
        return false
      }

      setFileList([...fileList, file])
      return false
    },
    onRemove: (file) => {
      setFileList(fileList.filter(f => f.uid !== file.uid))
    }
  }

  // Filtrar RFPs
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
      width: '30%'
    },
    {
      title: 'Área',
      dataIndex: 'area',
      key: 'area',
      width: '20%',
      render: (area, record) => (
        <Select
          value={area}
          onChange={(value) => updateSection(record.id, 'area', value)}
          style={{ width: '100%' }}
          size="small"
        >
          <Select.Option value="Comercial">Comercial</Select.Option>
          <Select.Option value="Técnica">Técnica</Select.Option>
          <Select.Option value="Legal">Legal</Select.Option>
          <Select.Option value="Marketing">Marketing</Select.Option>
          <Select.Option value="Seguridad IT / GDPR">Seguridad IT / GDPR</Select.Option>
          <Select.Option value="Medio Ambiente">Medio Ambiente</Select.Option>
          <Select.Option value="Operaciones">Operaciones</Select.Option>
          <Select.Option value="Otra">Otra</Select.Option>
        </Select>
      )
    },
    {
      title: 'Prioridad',
      dataIndex: 'priority',
      key: 'priority',
      width: '15%',
      render: (priority) => (
        <Tag color={priority === 'critical' ? 'red' : 'default'}>
          {priority === 'critical' ? 'Crítico' : 'Opcional'}
        </Tag>
      )
    },
    {
      title: 'Responsable',
      dataIndex: 'assigned_to',
      key: 'assigned_to',
      width: '25%',
      render: (assigned, record) => (
        <Input
          value={assigned || ''}
          onChange={(e) => updateSection(record.id, 'assigned_to', e.target.value)}
          placeholder="Asignar..."
          size="small"
        />
      )
    },
    {
      title: 'Estado',
      dataIndex: 'section_status',
      key: 'section_status',
      width: '10%',
      render: (status, record) => (
        <Tag
          color={status === 'done' ? 'green' : status === 'in_progress' ? 'blue' : 'default'}
          style={{ cursor: 'pointer' }}
          onClick={() => {
            const nextStatus = status === 'pending' ? 'in_progress' : status === 'in_progress' ? 'done' : 'pending'
            updateSection(record.id, 'section_status', nextStatus)
          }}
        >
          {status === 'done' ? 'Hecho' : status === 'in_progress' ? 'En progreso' : 'Pendiente'}
        </Tag>
      )
    }
  ]

  const updateSection = async (sectionId, field, value) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()

      await axios.put(
        `/api/rfp-sections/${sectionId}`,
        { [field]: value },
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`
          }
        }
      )

      setCurrentRfp({
        ...currentRfp,
        sections: currentRfp.sections.map(s =>
          s.id === sectionId ? { ...s, [field]: value } : s
        )
      })
    } catch (error) {
      console.error('Error updating section:', error)
    }
  }

  // Función para calcular urgencia de deadline
  const getDeadlineUrgency = (deadline) => {
    if (!deadline) return null
    const now = new Date()
    const deadlineDate = new Date(deadline)
    const hoursLeft = (deadlineDate - now) / (1000 * 60 * 60)

    if (hoursLeft < 0) return { level: 'passed', color: 'red', icon: <ExclamationCircleOutlined />, text: 'Vencido' }
    if (hoursLeft < 6) return { level: 'critical', color: 'red', icon: <BellOutlined />, text: `${Math.floor(hoursLeft)}h` }
    if (hoursLeft < 24) return { level: 'high', color: 'orange', icon: <ClockCircleOutlined />, text: `${Math.floor(hoursLeft)}h` }
    if (hoursLeft < 48) return { level: 'medium', color: 'gold', icon: <ClockCircleOutlined />, text: '< 2 días' }
    return null
  }

  // ========================================================================
  // RENDER: Vista principal (lista + carga)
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
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setShowNewRfpModal(true)}
          >
            Nueva RFP
          </Button>
        </header>

        {/* Filtros */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
          <Search
            placeholder="Buscar..."
            allowClear
            onChange={e => setFilters({ ...filters, search: e.target.value })}
            style={{ width: 300 }}
          />
          <Select
            placeholder="Viabilidad"
            allowClear
            style={{ width: 140 }}
            onChange={value => setFilters({ ...filters, viability: value })}
          >
            <Select.Option value="alta">Alta</Select.Option>
            <Select.Option value="media">Media</Select.Option>
            <Select.Option value="baja">Baja</Select.Option>
          </Select>
          <Select
            placeholder="Estado"
            allowClear
            style={{ width: 140 }}
            onChange={value => setFilters({ ...filters, status: value })}
          >
            <Select.Option value="nueva">Nueva</Select.Option>
            <Select.Option value="analizada">Analizada</Select.Option>
            <Select.Option value="revisada">Revisada</Select.Option>
            <Select.Option value="en_decision">En decisión</Select.Option>
            <Select.Option value="archivada">Archivada</Select.Option>
          </Select>
        </div>

        {/* Lista tipo tabla */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: '60px' }}>
            <Spin size="large" />
          </div>
        ) : filteredRfps.length === 0 ? (
          <Empty
            description="No hay RFPs que mostrar"
            style={{ padding: '60px' }}
          >
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setShowNewRfpModal(true)}
            >
              Crear primera RFP
            </Button>
          </Empty>
        ) : (
          <ul className="row-list" aria-label="RFPs Analizadas">
            {filteredRfps.map(rfp => (
              <li key={rfp.id} className="row-list-item">
                <span className="home-action-icon" aria-hidden="true">
                  <FileTextOutlined />
                </span>

                <div className="cell-stack" style={{ flex: 1, minWidth: 0 }}>
                  <span className="cell-title">{rfp.name}</span>
                  <span className="cell-sub">
                    <Tag
                      color={VIABILITY_CONFIG[rfp.viability]?.color}
                      style={{ marginRight: 8, fontSize: 11 }}
                    >
                      {VIABILITY_CONFIG[rfp.viability]?.label}
                    </Tag>
                    {rfp.viability_reason ?
                      (rfp.viability_reason.length > 100 ? rfp.viability_reason.substring(0, 100) + '...' : rfp.viability_reason)
                      : 'Sin análisis detallado'
                    }
                  </span>

                  {/* Progress inline si está procesando */}
                  {rfp.status === 'nueva' && (
                    <Progress
                      percent={100}
                      status="active"
                      strokeColor={{ from: '#108ee9', to: '#87d068' }}
                      size="small"
                      showInfo={false}
                      style={{ marginTop: 4 }}
                    />
                  )}
                </div>

                <span className="cell-muted row-list-meta">
                  {new Date(rfp.created_at).toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric'
                  })}
                </span>

                <button className="btn-default" onClick={() => loadRfpDetail(rfp.id)}>
                  <DownloadOutlined /> Abrir
                </button>

                <Dropdown
                  trigger={['click']}
                  placement="bottomRight"
                  menu={{
                    items: [
                      {
                        key: 'delete',
                        icon: <DeleteOutlined />,
                        label: 'Eliminar',
                        danger: true,
                        onClick: () => {
                          modal.confirm({
                            title: `¿Eliminar «${rfp.name}»?`,
                            content: 'Se eliminarán todos los datos asociados. Esta acción no se puede deshacer.',
                            okText: 'Eliminar',
                            okButtonProps: { danger: true },
                            cancelText: 'Cancelar',
                            onOk: async () => {
                              try {
                                const { data: { session } } = await supabase.auth.getSession()
                                await axios.delete(`/api/analyze-rfp/${rfp.id}`, {
                                  headers: { Authorization: `Bearer ${session.access_token}` }
                                })
                                message.success('RFP eliminada')
                                loadRfps()
                              } catch (error) {
                                console.error('Error deleting RFP:', error)
                                message.error('Error al eliminar: ' + (error.response?.data?.error || error.message))
                              }
                            }
                          })
                        }
                      }
                    ]
                  }}
                >
                  <Button
                    type="text"
                    size="small"
                    icon={<MoreOutlined />}
                    aria-label={`Acciones: ${rfp.name}`}
                  />
                </Dropdown>
              </li>
            ))}
          </ul>
        )}

        {/* Modal Nueva RFP */}
        <Modal
          title="Nueva RFP"
          open={showNewRfpModal}
          onCancel={() => {
            setShowNewRfpModal(false)
            setRfpName('')
            setFileList([])
          }}
          footer={[
            <Button key="cancel" onClick={() => setShowNewRfpModal(false)}>
              Cancelar
            </Button>,
            <Button
              key="submit"
              type="primary"
              loading={analyzing}
              onClick={handleAnalyze}
              disabled={!rfpName.trim() || fileList.length === 0}
            >
              Analizar RFP
            </Button>
          ]}
          width={600}
        >
          <div style={{ padding: '12px 0' }}>
            <Input
              placeholder="Nombre de la RFP (ej: VWFS - Test análisis)"
              value={rfpName}
              onChange={e => setRfpName(e.target.value)}
              disabled={analyzing}
              style={{ marginBottom: 16 }}
              size="large"
            />

            <Dragger {...uploadProps} disabled={analyzing}>
              <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ fontSize: 48 }} />
              </p>
              <p className="ant-upload-text">Click o arrastra archivos aquí</p>
              <p className="ant-upload-hint">
                Soporta PDF y DOCX (máx 25MB por archivo)
              </p>
            </Dragger>

            {analyzing && (
              <div style={{ marginTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span>Analizando con IA...</span>
                  <span style={{ color: '#888' }}>{Math.round(analysisProgress)}%</span>
                </div>
                <Progress
                  percent={analysisProgress}
                  showInfo={false}
                  strokeColor="#1890ff"
                />
              </div>
            )}
          </div>
        </Modal>
      </div>
    )
  }

  // ========================================================================
  // RENDER: Vista de detalle de RFP
  // ========================================================================
  return (
    <div className="rfp-analyzer">
      {modalContextHolder}
      <header className="rfp-header">
        <div>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => setCurrentRfp(null)}
            style={{ marginRight: 16 }}
          >
            Volver
          </Button>
          <h1 style={{ display: 'inline-block', margin: 0 }}>{currentRfp.name}</h1>
          <div style={{ marginTop: 8 }}>
            <RFPTags
              rfpId={currentRfp.id}
              currentTags={currentTags}
              onTagsChange={setCurrentTags}
            />
          </div>
        </div>
        <div>
          <Dropdown
            menu={{
              items: Object.keys(STATUS_CONFIG).map(key => ({
                key,
                label: STATUS_CONFIG[key].label,
                icon: STATUS_CONFIG[key].icon,
                onClick: () => updateStatus(currentRfp.id, key)
              }))
            }}
          >
            <Button>
              Cambiar estado: <Tag color={STATUS_CONFIG[currentRfp.status]?.color}>{STATUS_CONFIG[currentRfp.status]?.label}</Tag>
            </Button>
          </Dropdown>
        </div>
      </header>

      <div className="rfp-content">
        {/* Viabilidad */}
        <Card className={`viability-card viability-${currentRfp.viability}`}>
          <h3>
            <span className="viability-icon">{VIABILITY_CONFIG[currentRfp.viability]?.icon}</span>
            Viabilidad: {VIABILITY_CONFIG[currentRfp.viability]?.label}
          </h3>
          <p>{currentRfp.viability_reason}</p>
        </Card>

        <Card>
          <Tabs
            defaultActiveKey="overview"
            items={[
              {
                key: 'overview',
                label: (
                  <span>
                    <FileTextOutlined /> Resumen
                  </span>
                ),
                children: (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {(currentRfp.summary || currentRfp.client_name) && (
                      <Card title="Resumen del pliego">
                        {currentRfp.client_name && <p><strong>Cliente:</strong> {currentRfp.client_name}</p>}
                        {currentRfp.summary && <p style={{ margin: 0 }}>{currentRfp.summary}</p>}
                      </Card>
                    )}

                    {(currentRfp.deadlines?.deadline || currentRfp.deadlines?.milestones?.length > 0) && (
                      <Card title="Plazos Críticos">
                        {currentRfp.deadlines.deadline && (
                          <p><strong>Deadline de propuesta:</strong> {new Date(currentRfp.deadlines.deadline).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                        )}
                        {currentRfp.deadlines.milestones?.length > 0 && (
                          <Timeline
                            items={currentRfp.deadlines.milestones.map(m => ({
                              children: (
                                <div>
                                  <div><strong>{new Date(m.date).toLocaleDateString('es-ES')}</strong></div>
                                  <div className="cell-muted">{m.description}</div>
                                </div>
                              )
                            }))}
                          />
                        )}
                      </Card>
                    )}

                    {/* Generar Documentos */}
                    <Card title="Generar Documentos">
                      <div style={{ display: 'flex', gap: 12 }}>
                        <Button
                          type="primary"
                          icon={<FileWordOutlined />}
                          onClick={() => generateDocument('viability')}
                        >
                          Informe de Viabilidad (.docx)
                        </Button>
                        <Button
                          icon={<FileWordOutlined />}
                          onClick={() => generateDocument('tasks')}
                        >
                          Plan de Reparto de Tareas (.docx)
                        </Button>
                      </div>
                    </Card>
                  </div>
                )
              },
              {
                key: 'requirements',
                label: (
                  <span>
                    <UnorderedListOutlined /> Requisitos
                  </span>
                ),
                children: <RFPRequirements rfpId={currentRfp.id} />
              },
              {
                key: 'risks',
                label: (
                  <span>
                    <WarningOutlined /> Riesgos
                  </span>
                ),
                children: currentRfp.risks?.length > 0 ? (
                  <Timeline
                    items={currentRfp.risks.map(risk => ({
                      color: risk.severity === 'high' ? 'red' : risk.severity === 'medium' ? 'orange' : 'blue',
                      children: (
                        <div>
                          <div><strong>{risk.risk}</strong></div>
                          <div className="cell-muted">{risk.description}</div>
                        </div>
                      )
                    }))}
                  />
                ) : (
                  <Empty description="No se identificaron riesgos" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                )
              },
              {
                key: 'sections',
                label: (
                  <span>
                    <TeamOutlined /> Reparto de trabajo
                  </span>
                ),
                children: currentRfp.sections?.length > 0 ? (
                  <Table
                    columns={sectionsColumns}
                    dataSource={currentRfp.sections}
                    rowKey="id"
                    pagination={false}
                    size="small"
                  />
                ) : (
                  <Empty description="Sin reparto de trabajo" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                )
              },
              {
                key: 'scoring',
                label: (
                  <span>
                    <TrophyOutlined /> Scoring
                  </span>
                ),
                children: <RFPScoring rfpId={currentRfp.id} />
              }
            ]}
          />
        </Card>
      </div>
    </div>
  )
}
