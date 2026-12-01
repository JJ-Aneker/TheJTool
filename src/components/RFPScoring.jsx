// Puntuación go/no-go de una RFP (valoración manual del equipo, guardado automático)
import { useState, useEffect, useRef } from 'react'
import { Card, Slider, Input, Progress, Tag, Spin, Button } from 'antd'
import { TrophyOutlined, CheckCircleFilled, MinusCircleFilled, CloseCircleFilled } from '@ant-design/icons'
import { supabase } from '../config/supabaseClient'
import { message } from '../utils/message'
import axios from 'axios'

const { TextArea } = Input

const SCORE_COMPONENTS = [
  { key: 'viabilidad_tecnica', label: 'Viabilidad técnica', weight: 0.30, hint: '¿Cubre Therefore™ lo que pide el pliego? 100 = encaje total.' },
  { key: 'margen_esperado', label: 'Margen esperado', weight: 0.25, hint: 'Rentabilidad prevista del proyecto. 100 = margen muy bueno.' },
  { key: 'expertise_equipo', label: 'Expertise del equipo', weight: 0.20, hint: 'Experiencia del equipo en proyectos parecidos. 100 = experiencia probada.' },
  { key: 'riesgo_contractual', label: 'Riesgo contractual', weight: 0.15, hint: '100 = cláusulas asumibles; 0 = penalizaciones o garantías inaceptables.' },
  { key: 'timeline_factible', label: 'Plazos factibles', weight: 0.10, hint: '100 = plazos holgados; 0 = imposibles de cumplir.' }
]

const VIABILITY_PRESET = { alta: 80, media: 50, baja: 20 }

const EMPTY_SCORES = SCORE_COMPONENTS.reduce((acc, c) => ({ ...acc, [c.key]: null }), { notes: '' })

const RECOMMENDATION = {
  go: { label: 'Go', className: 'is-go', icon: <CheckCircleFilled /> },
  review: { label: 'Revisar', className: 'is-review', icon: <MinusCircleFilled /> },
  no_go: { label: 'No-go', className: 'is-nogo', icon: <CloseCircleFilled /> }
}

export default function RFPScoring({ rfpId, viability, onSaved }) {
  const [loading, setLoading] = useState(true)
  const [saveState, setSaveState] = useState('idle')
  const [scores, setScores] = useState(EMPTY_SCORES)
  const [prefilled, setPrefilled] = useState(false)
  const latest = useRef(scores)
  latest.current = scores

  useEffect(() => {
    loadScoring()
  }, [rfpId])

  const loadScoring = async () => {
    try {
      setLoading(true)
      const { data: { session } } = await supabase.auth.getSession()
      const response = await axios.get(`/api/rfp-scoring/${rfpId}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })

      if (response.data) {
        const loaded = { notes: response.data.notes ?? '' }
        SCORE_COMPONENTS.forEach(c => {
          loaded[c.key] = response.data[c.key] == null ? null : Number(response.data[c.key])
        })
        setScores(loaded)
        setPrefilled(false)
      } else if (VIABILITY_PRESET[viability] != null) {
        setScores({ ...EMPTY_SCORES, viabilidad_tecnica: VIABILITY_PRESET[viability] })
        setPrefilled(true)
      } else {
        setScores(EMPTY_SCORES)
      }
    } catch (error) {
      console.error('Error loading scoring:', error)
      message.error('No se pudo cargar la puntuación: ' + (error.response?.data?.error || error.message))
    } finally {
      setLoading(false)
    }
  }

  const save = async (next) => {
    try {
      setSaveState('saving')
      const { data: { session } } = await supabase.auth.getSession()
      const response = await axios.post('/api/rfp-scoring', { rfp_id: rfpId, ...next }, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      })
      setSaveState('saved')
      setPrefilled(false)
      onSaved?.({ score_total: response.data.score_total, recommendation: response.data.recommendation })
    } catch (error) {
      console.error('Error saving scoring:', error)
      setSaveState('error')
      message.error('No se pudo guardar la puntuación: ' + (error.response?.data?.error || error.message))
    }
  }

  const setValue = (key, value) => setScores(s => ({ ...s, [key]: value }))
  const commit = () => save(latest.current)

  const pending = SCORE_COMPONENTS.filter(c => scores[c.key] == null)
  const complete = pending.length === 0
  const total = complete
    ? Math.round(SCORE_COMPONENTS.reduce((sum, c) => sum + scores[c.key] * c.weight, 0) * 100) / 100
    : null
  const recKey = total == null ? null : total >= 70 ? 'go' : total >= 50 ? 'review' : 'no_go'
  const rec = recKey ? RECOMMENDATION[recKey] : null

  const saveLabel = {
    idle: '',
    saving: 'Guardando…',
    saved: 'Cambios guardados',
    error: 'No se guardó el último cambio'
  }[saveState]

  if (loading) return <Card><Spin /></Card>

  return (
    <Card
      title={
        <div className="rfp-card-title">
          <TrophyOutlined aria-hidden="true" />
          <span>Puntuación go/no-go</span>
        </div>
      }
      extra={<span className={`rfp-save-state is-${saveState}`} role="status" aria-live="polite">{saveLabel}</span>}
    >
      <p className="rfp-score-intro">
        Valora cada criterio de 0 a 100 (100 es siempre lo más favorable). La recomendación se calcula con los pesos
        indicados: Go desde 70, Revisar desde 50. Los cambios se guardan solos.
      </p>

      <div className={`rfp-score-verdict ${rec ? rec.className : 'is-empty'}`} role="status" aria-live="polite">
        <div className="rfp-score-total">
          <strong>{total == null ? '—' : total}</strong>
          <span>Puntuación total sobre 100</span>
        </div>
        <div className="rfp-score-label">
          {rec ? (
            <strong>
              <span aria-hidden="true">{rec.icon}</span>
              Recomendación: {rec.label}
            </strong>
          ) : (
            <strong className="is-empty">
              {pending.length === SCORE_COMPONENTS.length
                ? 'Sin puntuar'
                : `Faltan ${pending.length} ${pending.length === 1 ? 'criterio' : 'criterios'} por valorar`}
            </strong>
          )}
          <Progress percent={total ?? 0} showInfo={false} aria-hidden="true" />
        </div>
      </div>

      {prefilled && (
        <p className="rfp-score-prefill">
          La viabilidad técnica parte de la valoración de la IA («{viability}»). Ajústala si no estás de acuerdo.
        </p>
      )}

      <div className="rfp-score-list">
        {SCORE_COMPONENTS.map(comp => {
          const value = scores[comp.key]
          const labelId = `rfp-score-${comp.key}`
          return (
            <div key={comp.key} className="rfp-score-item">
              <div className="rfp-score-head">
                <div className="rfp-score-name">
                  <span id={labelId}>{comp.label}</span>
                  <Tag>{comp.weight * 100}% del total</Tag>
                </div>
                <span className={`rfp-score-value ${value == null ? 'is-empty' : ''}`}>
                  {value == null ? 'Sin valorar' : value}
                </span>
              </div>
              <p className="rfp-score-hint">{comp.hint}</p>
              <div className="rfp-score-control">
                <Slider
                  min={0}
                  max={100}
                  value={value ?? 50}
                  className={value == null ? 'is-unset' : ''}
                  onChange={(v) => setValue(comp.key, v)}
                  onChangeComplete={commit}
                  ariaLabelledByForHandle={labelId}
                  tooltip={{ formatter: (v) => `${v} pts` }}
                />
                {value == null && (
                  <Button size="small" onClick={() => { setValue(comp.key, 50); setTimeout(commit) }}>
                    Valorar
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="rfp-score-notes">
        <label htmlFor="rfp-score-notes" className="rfp-label">Notas de la valoración</label>
        <TextArea
          id="rfp-score-notes"
          rows={3}
          value={scores.notes}
          onChange={e => setValue('notes', e.target.value)}
          onBlur={commit}
          placeholder="Por qué se ha puntuado así, dudas a confirmar con el cliente…"
        />
      </div>
    </Card>
  )
}
