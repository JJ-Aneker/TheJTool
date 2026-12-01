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
      aria-label={`Notas del requisito: ${record.requirement_text}`}
      size="small"
      autoSize={{ minRows: 1, maxRows: 3 }}
    />
  )
}

const EFFORT_CONFIG = {
  bajo: { label: '< 2 días' },
  medio: { label: '2-5 días' },
  alto: { label: '5-10 días' },
  muy_alto: { label: '> 10 días' }
}

export default function RFPRequirements({ rfpId }) {
  const [loading, setLoading] = useState(true)
  const [requirements, setRequirements] = useState([])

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
    setRequirements(reqs => reqs.map(r => (r.id === id ? { ...r, [field]: value } : r)))
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await axios.put(`/api/rfp-requirements/${id}`, {
        [field]: value
      }, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })
    } catch (error) {
      console.error('Error updating requirement:', error)
      setRequirements(previous)
      message.error('No se pudo guardar el cambio: ' + (error.response?.data?.error || error.message))
    }
  }

  const columns = [
    {
      title: '#',
      dataIndex: 'priority',
      key: 'priority',
      width: 60,
      render: (priority) => (
        <Tag color={priority >= 8 ? 'red' : priority >= 5 ? 'orange' : 'blue'}>
          {priority}
        </Tag>
      ),
      sorter: (a, b) => b.priority - a.priority
    },
    {
      title: 'Requisito',
      dataIndex: 'requirement_text',
      key: 'requirement_text',
      width: 380
    },
    {
      title: 'Categoría',
      dataIndex: 'category',
      key: 'category',
      width: 140,
      filters: CATEGORIES.map(c => ({ text: c, value: c })),
      onFilter: (value, record) => record.category === value,
      render: (category, record) => (
        <Select
          value={category}
          onChange={(value) => handleUpdate(record.id, 'category', value)}
          options={CATEGORIES.map(c => ({ value: c, label: c }))}
          aria-label="Categoría"
          size="small"
          style={{ width: '100%' }}
        />
      )
    },
    {
      title: 'Cobertura Therefore™',
      dataIndex: 'therefore_coverage',
      key: 'therefore_coverage',
      width: 150,
      filters: Object.keys(COVERAGE_CONFIG).map(k => ({
        text: COVERAGE_CONFIG[k].label,
        value: k
      })),
      onFilter: (value, record) => record.therefore_coverage === value,
      render: (coverage, record) => (
        <Select
          value={coverage}
          onChange={(value) => handleUpdate(record.id, 'therefore_coverage', value)}
          options={Object.entries(COVERAGE_CONFIG).map(([value, c]) => ({ value, label: c.label }))}
          aria-label="Cobertura en Therefore™"
          size="small"
          style={{ width: '100%' }}
        />
      )
    },
    {
      title: 'Esfuerzo',
      dataIndex: 'effort_level',
      key: 'effort_level',
      width: 130,
      filters: Object.keys(EFFORT_CONFIG).map(k => ({
        text: EFFORT_CONFIG[k].label,
        value: k
      })),
      onFilter: (value, record) => record.effort_level === value,
      render: (effort, record) => (
        <Select
          value={effort}
          onChange={(value) => handleUpdate(record.id, 'effort_level', value)}
          options={Object.entries(EFFORT_CONFIG).map(([value, e]) => ({ value, label: e.label }))}
          aria-label="Esfuerzo estimado"
          size="small"
          style={{ width: '100%' }}
        />
      )
    },
    {
      title: 'Notas',
      dataIndex: 'notes',
      key: 'notes',
      width: 280,
      render: (_, record) => <NotesCell record={record} onSave={handleUpdate} />
    }
  ]

  // Calcular resumen
  const summary = {
    total: requirements.length,
    nativo: requirements.filter(r => r.therefore_coverage === 'nativo').length,
    desarrollo: requirements.filter(r => r.therefore_coverage === 'desarrollo').length,
    alto_esfuerzo: requirements.filter(r => r.effort_level === 'alto' || r.effort_level === 'muy_alto').length
  }

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileSearchOutlined />
          <span>Requisitos técnicos</span>
        </div>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <Spin />
        </div>
      ) : requirements.length === 0 ? (
        <Empty
          description="Esta RFP no tiene requisitos extraídos. Si el análisis falló, usa «Reanalizar» en la lista de RFPs."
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

          <Table
            columns={columns}
            dataSource={requirements}
            rowKey="id"
            size="small"
            pagination={{ pageSize: 20 }}
            scroll={{ x: 1200 }}
          />
        </>
      )}
    </Card>
  )
}
