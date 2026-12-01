// Componente de Scoring para RFP Analyzer
import { useState, useEffect } from 'react'
import { Card, Slider, Button, Input, Progress, Tag, Spin } from 'antd'
import { TrophyOutlined, SaveOutlined, CheckCircleFilled, MinusCircleFilled, CloseCircleFilled } from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'

const { TextArea } = Input

const SCORE_COMPONENTS = [
  { key: 'viabilidad_tecnica', label: 'Viabilidad técnica', weight: 0.30 },
  { key: 'margen_esperado', label: 'Margen esperado', weight: 0.25 },
  { key: 'expertise_equipo', label: 'Expertise del equipo', weight: 0.20 },
  { key: 'riesgo_contractual', label: 'Riesgo contractual', weight: 0.15 },
  { key: 'timeline_factible', label: 'Plazos factibles', weight: 0.10 }
]

export default function RFPScoring({ rfpId }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [scores, setScores] = useState({
    viabilidad_tecnica: 50,
    margen_esperado: 50,
    expertise_equipo: 50,
    riesgo_contractual: 50,
    timeline_factible: 50,
    notes: ''
  })
  const [totalScore, setTotalScore] = useState(0)
  const [recommendation, setRecommendation] = useState('review')

  useEffect(() => {
    loadScoring()
  }, [rfpId])

  useEffect(() => {
    // Calcular score total
    const total = SCORE_COMPONENTS.reduce((sum, comp) => {
      return sum + (scores[comp.key] * comp.weight)
    }, 0)
    setTotalScore(Math.round(total * 100) / 100)

    // Determinar recomendación
    if (total >= 70) setRecommendation('go')
    else if (total >= 50) setRecommendation('review')
    else setRecommendation('no_go')
  }, [scores])

  const loadScoring = async () => {
    try {
      setLoading(true)
      const { data: { session } } = await supabase.auth.getSession()
      const response = await axios.get(`/api/rfp-scoring/${rfpId}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })

      if (response.data) {
        setScores({
          viabilidad_tecnica: response.data.viabilidad_tecnica || 50,
          margen_esperado: response.data.margen_esperado || 50,
          expertise_equipo: response.data.expertise_equipo || 50,
          riesgo_contractual: response.data.riesgo_contractual || 50,
          timeline_factible: response.data.timeline_factible || 50,
          notes: response.data.notes || ''
        })
      }
    } catch (error) {
      console.error('Error loading scoring:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      const { data: { session } } = await supabase.auth.getSession()
      await axios.post('/api/rfp-scoring', {
        rfp_id: rfpId,
        ...scores
      }, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })

      message.success('Scoring guardado')
    } catch (error) {
      console.error('Error saving scoring:', error)
      message.error('Error al guardar scoring')
    } finally {
      setSaving(false)
    }
  }

  const getRecommendationConfig = () => {
    if (recommendation === 'go') return { label: 'GO', className: 'is-go', icon: <CheckCircleFilled /> }
    if (recommendation === 'review') return { label: 'Revisar', className: 'is-review', icon: <MinusCircleFilled /> }
    return { label: 'NO-GO', className: 'is-nogo', icon: <CloseCircleFilled /> }
  }

  const recConfig = getRecommendationConfig()

  if (loading) return <Card><Spin /></Card>

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <TrophyOutlined />
          <span>Sistema de Scoring Automático</span>
        </div>
      }
      extra={
        <Button
          type="primary"
          icon={<SaveOutlined />}
          onClick={handleSave}
          loading={saving}
        >
          Guardar
        </Button>
      }
    >
      <div className={`rfp-score-verdict ${recConfig.className}`} role="status" aria-live="polite">
        <div className="rfp-score-total">
          <strong>{totalScore}</strong>
          <span>Puntuación total sobre 100</span>
        </div>
        <div className="rfp-score-label">
          <strong>
            <span aria-hidden="true">{recConfig.icon}</span>
            Recomendación: {recConfig.label}
          </strong>
          <Progress percent={totalScore} showInfo={false} aria-hidden="true" />
        </div>
      </div>

      {/* Componentes del Score */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {SCORE_COMPONENTS.map(comp => (
          <div key={comp.key}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: 8,
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 500, fontSize: 13 }}>{comp.label}</span>
                <Tag color="blue" style={{ fontSize: 10 }}>
                  {(comp.weight * 100)}% peso
                </Tag>
              </div>
              <span className="rfp-score-value">
                {scores[comp.key]}
              </span>
            </div>
            <Slider
              min={0}
              max={100}
              value={scores[comp.key]}
              onChange={(value) => setScores({ ...scores, [comp.key]: value })}
              ariaLabelForHandle={comp.label}
              tooltip={{
                formatter: (value) => `${value} pts`
              }}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              Contribuye {Math.round(scores[comp.key] * comp.weight * 100) / 100} pts al total
            </div>
          </div>
        ))}
      </div>

      {/* Notas */}
      <div style={{ marginTop: 20 }}>
        <label htmlFor="rfp-score-notes" style={{ fontSize: 13, fontWeight: 500, display: 'block', marginBottom: 6 }}>
          Notas del Análisis
        </label>
        <TextArea
          id="rfp-score-notes"
          rows={3}
          value={scores.notes}
          onChange={e => setScores({ ...scores, notes: e.target.value })}
          placeholder="Justificación del scoring, consideraciones adicionales..."
        />
      </div>
    </Card>
  )
}
