// Componente de Requisitos Extraídos con IA
import { useState, useEffect } from 'react'
import { Card, Table, Tag, Select, Input, Spin, Empty } from 'antd'
import { FileSearchOutlined } from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'

const CATEGORIES = ['Core DMS', 'Autenticación', 'Web/Portal', 'Integración', 'Workflow', 'Seguridad', 'Búsqueda', 'Reporting', 'Otros']

const COVERAGE_CONFIG = {
  nativo: { label: 'Nativo' },
  desarrollo: { label: 'Desarrollo' },
  integracion: { label: 'Integración' },
  no_aplica: { label: 'No aplica' }
}

function NotesCell({ record, onSave }) {
  const [value, setValue] = useState(record.notes || '')

  useEffect(() => {
    setValue(record.notes || '')
  }, [record.notes])

  const commit = () => {
    if (value !== (record.notes || '')) onSave(record.id, 'notes', value)
  }

  return (
    <Input.TextArea
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      placeholder="Añadir nota"
      aria-label={`Notas: ${record.requirement_text?.slice(0, 60)}`}
      variant="borderless"
      className="rfp-inline-notes"
      size="small"
      autoSize={{ minRows: 1, maxRows: 6 }}
    />
  )
}

const EFFORT_CONFIG = {
  bajo: { label: '< 2 días' },
  medio: { label: '2-5 días' },
  alto: { label: '5-10 días' },
  muy_alto: { label: '> 10 días' }
}

const shortText = (text, max = 60) => (text && text.length > max ? `${text.slice(0, max)}…` : text || '')

const summarize = (reqs) => ({
  total: reqs.length,
  nativo: reqs.filter(r => r.therefore_coverage === 'nativo').length,
  desarrollo: reqs.filter(r => r.therefore_coverage === 'desarrollo').length,
  alto_esfuerzo: reqs.filter(r => r.effort_level === 'alto' || r.effort_level === 'muy_alto').length
})

export default function RFPRequirements({ rfpId, onSummaryChange }) {
  const [loading, setLoading] = useState(true)
  const [requirements, setRequirements] = useState([])
  const [saveState, setSaveState] = useState('idle')

  useEffect(() => {
    loadRequirements()
  }, [rfpId])

  const loadRequirements = async () => {
    try {
      setLoading(true)
      const { data: { session } } = await supabase.auth.getSession()
      const response = await axios.get(`/api/rfp-requirements/${rfpId}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })
      setRequirements(response.data)
    } catch (error) {
      console.error('Error loading requirements:', error)
      message.error('No se pudieron cargar los requisitos: ' + (error.response?.data?.error || error.message))
    } finally {
      setLoading(false)
    }
  }

  const handleUpdate = async (id, field, value) => {
    const previous = requirements
    const next = requirements.map(r => (r.id === id ? { ...r, [field]: value } : r))
    setRequirements(next)
    setSaveState('saving')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await axios.put(`/api/rfp-requirements/${id}`, {
        [field]: value
      }, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })
      setSaveState('saved')
      if (field === 'therefore_coverage' || field === 'effort_level') onSummaryChange?.(summarize(next))
    } catch (error) {
      console.error('Error updating requirement:', error)
      setRequirements(previous)
      setSaveState('error')
      message.error('No se pudo guardar el cambio: ' + (error.response?.data?.error || error.message))
    }
  }

  const inlineSelect = (record, field, value, options, label) => (
    <Select
      value={value}
      onChange={(v) => handleUpdate(record.id, field, v)}
      options={options}
      aria-label={`${label}: ${shortText(record.requirement_text)}`}
      variant="borderless"
      className="rfp-inline-select"
      size="small"
      style={{ width: '100%' }}
      popupMatchSelectWidth={false}
    />
  )

  const columns = [
    {
      title: 'Prioridad',
      dataIndex: 'priority',
      key: 'priority',
      width: 84,
      render: (priority) => (
        <Tag color={priority >= 9 ? 'red' : priority >= 6 ? 'orange' : 'default'} aria-label={`Prioridad ${priority} de 10`}>
          {priority}
        </Tag>
      ),
      sorter: (a, b) => b.priority - a.priority
    },
    {
      title: 'Requisito',
      dataIndex: 'requirement_text',
      key: 'requirement_text'
    },
    {
      title: 'Categoría',
      dataIndex: 'category',
      key: 'category',
      width: 136,
      filters: CATEGORIES.map(c => ({ text: c, value: c })),
      onFilter: (value, record) => record.category === value,
      render: (category, record) => inlineSelect(record, 'category', category, CATEGORIES.map(c => ({ value: c, label: c })), 'Categoría')
    },
    {
      title: 'Cobertura Therefore™',
      dataIndex: 'therefore_coverage',
      key: 'therefore_coverage',
      width: 136,
      filters: Object.keys(COVERAGE_CONFIG).map(k => ({ text: COVERAGE_CONFIG[k].label, value: k })),
      onFilter: (value, record) => record.therefore_coverage === value,
      render: (coverage, record) => inlineSelect(
        record, 'therefore_coverage', coverage,
        Object.entries(COVERAGE_CONFIG).map(([value, c]) => ({ value, label: c.label })),
        'Cobertura en Therefore™'
      )
    },
    {
      title: 'Esfuerzo',
      dataIndex: 'effort_level',
      key: 'effort_level',
      width: 116,
      filters: Object.keys(EFFORT_CONFIG).map(k => ({ text: EFFORT_CONFIG[k].label, value: k })),
      onFilter: (value, record) => record.effort_level === value,
      render: (effort, record) => inlineSelect(
        record, 'effort_level', effort,
        Object.entries(EFFORT_CONFIG).map(([value, e]) => ({ value, label: e.label })),
        'Esfuerzo estimado'
      )
    },
    {
      title: 'Notas',
      dataIndex: 'notes',
      key: 'notes',
      width: 230,
      render: (_, record) => <NotesCell record={record} onSave={handleUpdate} />
    }
  ]

  const summary = summarize(requirements)

  const saveLabel = {
    idle: '',
    saving: 'Guardando…',
    saved: 'Cambios guardados',
    error: 'No se guardó el último cambio'
  }[saveState]

  return (
    <Card
      title={
        <div className="rfp-card-title">
          <FileSearchOutlined aria-hidden="true" />
          <span>Requisitos técnicos</span>
        </div>
      }
      extra={<span className={`rfp-save-state is-${saveState}`} role="status" aria-live="polite">{saveLabel}</span>}
    >
      {loading ? (
        <div className="rfp-loading">
          <Spin />
        </div>
      ) : requirements.length === 0 ? (
        <Empty
          description="Esta RFP no tiene requisitos extraídos. Si el análisis falló, vuelve a la lista y pulsa «Reanalizar» en el menú de la RFP."
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <>
          <dl className="rfp-req-summary">
            <div>
              <dt>Total</dt>
              <dd>{summary.total}</dd>
            </div>
            <div className="is-success">
              <dt>Nativos en Therefore™</dt>
              <dd>{summary.nativo}</dd>
            </div>
            <div className="is-warning">
              <dt>Requieren desarrollo</dt>
              <dd>{summary.desarrollo}</dd>
            </div>
            <div className="is-error">
              <dt>Esfuerzo alto o muy alto</dt>
              <dd>{summary.alto_esfuerzo}</dd>
            </div>
          </dl>

          <p className="rfp-req-legend">
            <strong>Cobertura:</strong> Nativo = Therefore™ lo incluye de serie · Integración = hay que conectarlo con
            otro sistema · Desarrollo = hay que programarlo · No aplica = fuera del alcance de un DMS.
            Haz clic en un valor para cambiarlo; se guarda al momento.
          </p>

          <Table
            columns={columns}
            dataSource={requirements}
            rowKey="id"
            size="small"
            pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
            scroll={{ x: 980 }}
            sticky={{ getContainer: () => document.querySelector('.rfp-analyzer') || window }}
          />
        </>
      )}
    </Card>
  )
}
