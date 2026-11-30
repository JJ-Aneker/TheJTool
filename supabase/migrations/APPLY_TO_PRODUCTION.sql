-- ============================================================================
-- MIGRACIÓN COMPLETA PARA PRODUCCIÓN - RFP ANALYZER
-- Aplica esto en Supabase SQL Editor de producción
-- ============================================================================

-- ============================================================================
-- PARTE 1: TABLAS BASE (20261125)
-- ============================================================================

CREATE TABLE IF NOT EXISTS rfp_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  files_urls JSONB NOT NULL DEFAULT '[]'::jsonb,

  viability TEXT CHECK (viability IN ('alta', 'media', 'baja')),
  viability_reason TEXT,
  deadlines JSONB DEFAULT '{}'::jsonb,
  deadline TIMESTAMPTZ, -- para alertas
  milestones JSONB DEFAULT '[]'::jsonb,
  risks JSONB DEFAULT '[]'::jsonb,
  technical_requirements JSONB DEFAULT '[]'::jsonb,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfp_analyses_user_id ON rfp_analyses(user_id);
CREATE INDEX IF NOT EXISTS idx_rfp_analyses_created_at ON rfp_analyses(created_at DESC);

ALTER TABLE rfp_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own RFP analyses" ON rfp_analyses;
CREATE POLICY "Users can view their own RFP analyses"
  ON rfp_analyses FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own RFP analyses" ON rfp_analyses;
CREATE POLICY "Users can insert their own RFP analyses"
  ON rfp_analyses FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own RFP analyses" ON rfp_analyses;
CREATE POLICY "Users can update their own RFP analyses"
  ON rfp_analyses FOR UPDATE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own RFP analyses" ON rfp_analyses;
CREATE POLICY "Users can delete their own RFP analyses"
  ON rfp_analyses FOR DELETE
  USING (auth.uid() = user_id);

-- Tabla rfp_sections
CREATE TABLE IF NOT EXISTS rfp_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID NOT NULL REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  section_name TEXT NOT NULL,
  area TEXT NOT NULL,
  responsible_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  priority TEXT CHECK (priority IN ('critical', 'optional')) DEFAULT 'optional',
  status TEXT CHECK (status IN ('pending', 'in_progress', 'completed')) DEFAULT 'pending',
  order_index INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfp_sections_rfp_id ON rfp_sections(rfp_id);
CREATE INDEX IF NOT EXISTS idx_rfp_sections_responsible ON rfp_sections(responsible_user_id);
CREATE INDEX IF NOT EXISTS idx_rfp_sections_order ON rfp_sections(rfp_id, order_index);

ALTER TABLE rfp_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view sections of their RFPs" ON rfp_sections;
CREATE POLICY "Users can view sections of their RFPs"
  ON rfp_sections FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_sections.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can insert sections for their RFPs" ON rfp_sections;
CREATE POLICY "Users can insert sections for their RFPs"
  ON rfp_sections FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_sections.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update sections of their RFPs" ON rfp_sections;
CREATE POLICY "Users can update sections of their RFPs"
  ON rfp_sections FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_sections.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete sections of their RFPs" ON rfp_sections;
CREATE POLICY "Users can delete sections of their RFPs"
  ON rfp_sections FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_sections.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

-- ============================================================================
-- PARTE 2: ESTADOS Y COMENTARIOS (20261126)
-- ============================================================================

ALTER TABLE rfp_analyses
ADD COLUMN IF NOT EXISTS status TEXT CHECK (status IN ('nueva', 'analizada', 'revisada', 'en_decision', 'archivada')) DEFAULT 'nueva';

ALTER TABLE rfp_analyses
ADD COLUMN IF NOT EXISTS client_name TEXT;

ALTER TABLE rfp_analyses
ADD COLUMN IF NOT EXISTS decision TEXT CHECK (decision IN ('go', 'no-go', 'pending')) DEFAULT 'pending',
ADD COLUMN IF NOT EXISTS decision_reason TEXT,
ADD COLUMN IF NOT EXISTS decision_date TIMESTAMPTZ;

-- Añadir campos que pueden faltar en tablas existentes
ALTER TABLE rfp_analyses
ADD COLUMN IF NOT EXISTS deadline TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS milestones JSONB DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS rfp_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID NOT NULL REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_id UUID REFERENCES rfp_sections(id) ON DELETE CASCADE,
  comment TEXT NOT NULL,
  mentioned_users UUID[],
  is_decision BOOLEAN DEFAULT false,
  decision_type VARCHAR(50),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfp_analyses_status ON rfp_analyses(status);
CREATE INDEX IF NOT EXISTS idx_rfp_analyses_decision ON rfp_analyses(decision);
CREATE INDEX IF NOT EXISTS idx_rfp_comments_rfp_id ON rfp_comments(rfp_id);
CREATE INDEX IF NOT EXISTS idx_rfp_comments_user_id ON rfp_comments(user_id);

ALTER TABLE rfp_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view comments of their RFPs" ON rfp_comments;
CREATE POLICY "Users can view comments of their RFPs"
  ON rfp_comments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_comments.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can insert comments on their RFPs" ON rfp_comments;
CREATE POLICY "Users can insert comments on their RFPs"
  ON rfp_comments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM rfp_analyses
      WHERE rfp_analyses.id = rfp_comments.rfp_id
      AND rfp_analyses.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update their own comments" ON rfp_comments;
CREATE POLICY "Users can update their own comments"
  ON rfp_comments FOR UPDATE
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete their own comments" ON rfp_comments;
CREATE POLICY "Users can delete their own comments"
  ON rfp_comments FOR DELETE
  USING (user_id = auth.uid());

-- ============================================================================
-- FUNCIONES Y TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_rfp_analyses_updated_at ON rfp_analyses;
CREATE TRIGGER update_rfp_analyses_updated_at
  BEFORE UPDATE ON rfp_analyses
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_rfp_sections_updated_at ON rfp_sections;
CREATE TRIGGER update_rfp_sections_updated_at
  BEFORE UPDATE ON rfp_sections
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_rfp_comments_updated_at ON rfp_comments;
CREATE TRIGGER update_rfp_comments_updated_at
  BEFORE UPDATE ON rfp_comments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE VIEW rfp_dashboard_stats AS
SELECT
  user_id,
  COUNT(*) as total_rfps,
  COUNT(*) FILTER (WHERE viability = 'alta') as viability_alta,
  COUNT(*) FILTER (WHERE viability = 'media') as viability_media,
  COUNT(*) FILTER (WHERE viability = 'baja') as viability_baja,
  COUNT(*) FILTER (WHERE status = 'nueva') as status_nueva,
  COUNT(*) FILTER (WHERE status = 'analizada') as status_analizada,
  COUNT(*) FILTER (WHERE status = 'revisada') as status_revisada,
  COUNT(*) FILTER (WHERE status = 'en_decision') as status_en_decision,
  COUNT(*) FILTER (WHERE status = 'archivada') as status_archivada,
  COUNT(*) FILTER (WHERE decision = 'go') as decision_go,
  COUNT(*) FILTER (WHERE decision = 'no-go') as decision_no_go
FROM rfp_analyses
GROUP BY user_id;

-- ============================================================================
-- PARTE 3: FUNCIONALIDADES AVANZADAS (20261127)
-- ============================================================================

-- Tags
CREATE TABLE IF NOT EXISTS rfp_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(50) NOT NULL UNIQUE,
  color VARCHAR(20) DEFAULT 'blue',
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS rfp_tag_assignments (
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  tag_id UUID REFERENCES rfp_tags(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ DEFAULT NOW(),
  assigned_by UUID REFERENCES auth.users(id),
  PRIMARY KEY (rfp_id, tag_id)
);

-- Requisitos
CREATE TABLE IF NOT EXISTS rfp_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  requirement_text TEXT NOT NULL,
  category VARCHAR(50),
  therefore_coverage VARCHAR(20) CHECK (therefore_coverage IN ('nativo', 'desarrollo', 'integracion', 'no_aplica')),
  effort_level VARCHAR(20) CHECK (effort_level IN ('bajo', 'medio', 'alto', 'muy_alto')),
  notes TEXT,
  priority INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfp_requirements_rfp ON rfp_requirements(rfp_id);

-- Biblioteca de respuestas
CREATE TABLE IF NOT EXISTS rfp_answer_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_text TEXT NOT NULL,
  question_category VARCHAR(50),
  answer_template TEXT NOT NULL,
  keywords TEXT[],
  usage_count INT DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_answer_library_keywords ON rfp_answer_library USING GIN(keywords);

CREATE TABLE IF NOT EXISTS rfp_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  library_answer_id UUID REFERENCES rfp_answer_library(id) ON DELETE SET NULL,
  question_text TEXT NOT NULL,
  answer_text TEXT NOT NULL,
  section VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfp_answers_rfp ON rfp_answers(rfp_id);

-- Scoring
CREATE TABLE IF NOT EXISTS rfp_scoring (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE UNIQUE,
  viabilidad_tecnica DECIMAL(5,2) DEFAULT 0,
  margen_esperado DECIMAL(5,2) DEFAULT 0,
  expertise_equipo DECIMAL(5,2) DEFAULT 0,
  riesgo_contractual DECIMAL(5,2) DEFAULT 0,
  timeline_factible DECIMAL(5,2) DEFAULT 0,
  score_total DECIMAL(5,2) GENERATED ALWAYS AS (
    (viabilidad_tecnica * 0.30 +
     margen_esperado * 0.25 +
     expertise_equipo * 0.20 +
     riesgo_contractual * 0.15 +
     timeline_factible * 0.10)
  ) STORED,
  recommendation VARCHAR(20) GENERATED ALWAYS AS (
    CASE
      WHEN (viabilidad_tecnica * 0.30 + margen_esperado * 0.25 + expertise_equipo * 0.20 + riesgo_contractual * 0.15 + timeline_factible * 0.10) >= 70 THEN 'go'
      WHEN (viabilidad_tecnica * 0.30 + margen_esperado * 0.25 + expertise_equipo * 0.20 + riesgo_contractual * 0.15 + timeline_factible * 0.10) >= 50 THEN 'review'
      ELSE 'no_go'
    END
  ) STORED,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Cláusulas de riesgo
CREATE TABLE IF NOT EXISTS rfp_risk_clauses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  clause_text TEXT NOT NULL,
  clause_type VARCHAR(50) CHECK (clause_type IN ('penalizacion', 'garantia', 'exclusividad', 'restrictivo', 'oportunidad')),
  risk_level VARCHAR(20) CHECK (risk_level IN ('alto', 'medio', 'bajo', 'positivo')),
  page_number INT,
  section_reference VARCHAR(100),
  recommendation TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_clauses_rfp ON rfp_risk_clauses(rfp_id);
CREATE INDEX IF NOT EXISTS idx_risk_clauses_type ON rfp_risk_clauses(clause_type);

-- Alertas
CREATE TABLE IF NOT EXISTS rfp_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfp_id UUID REFERENCES rfp_analyses(id) ON DELETE CASCADE,
  alert_type VARCHAR(50) CHECK (alert_type IN ('deadline_48h', 'deadline_24h', 'deadline_6h', 'status_change', 'new_comment', 'assignment')),
  alert_title VARCHAR(200) NOT NULL,
  alert_message TEXT,
  scheduled_for TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  recipients UUID[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alerts_scheduled ON rfp_alerts(scheduled_for) WHERE sent_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_alerts_rfp ON rfp_alerts(rfp_id);

-- Comparaciones
CREATE TABLE IF NOT EXISTS rfp_comparisons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  rfp_ids UUID[] NOT NULL,
  comparison_data JSONB,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Triggers funcionalidades avanzadas
CREATE OR REPLACE FUNCTION update_rfp_requirements_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS rfp_requirements_updated_at ON rfp_requirements;
CREATE TRIGGER rfp_requirements_updated_at
  BEFORE UPDATE ON rfp_requirements
  FOR EACH ROW
  EXECUTE FUNCTION update_rfp_requirements_updated_at();

CREATE OR REPLACE FUNCTION update_answer_library_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS answer_library_updated_at ON rfp_answer_library;
CREATE TRIGGER answer_library_updated_at
  BEFORE UPDATE ON rfp_answer_library
  FOR EACH ROW
  EXECUTE FUNCTION update_answer_library_updated_at();

CREATE OR REPLACE FUNCTION increment_answer_usage()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.library_answer_id IS NOT NULL THEN
    UPDATE rfp_answer_library
    SET usage_count = usage_count + 1,
        last_used_at = NOW()
    WHERE id = NEW.library_answer_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS answer_usage_increment ON rfp_answers;
CREATE TRIGGER answer_usage_increment
  AFTER INSERT ON rfp_answers
  FOR EACH ROW
  EXECUTE FUNCTION increment_answer_usage();

CREATE OR REPLACE FUNCTION create_deadline_alerts()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.deadline IS NOT NULL AND (OLD.deadline IS NULL OR OLD.deadline != NEW.deadline) THEN
    DELETE FROM rfp_alerts WHERE rfp_id = NEW.id AND alert_type LIKE 'deadline_%';

    IF NEW.deadline > NOW() + INTERVAL '48 hours' THEN
      INSERT INTO rfp_alerts (rfp_id, alert_type, alert_title, alert_message, scheduled_for)
      VALUES (
        NEW.id,
        'deadline_48h',
        'Deadline en 48 horas: ' || NEW.name,
        'El plazo de entrega de la propuesta vence en 48 horas',
        NEW.deadline - INTERVAL '48 hours'
      );
    END IF;

    IF NEW.deadline > NOW() + INTERVAL '24 hours' THEN
      INSERT INTO rfp_alerts (rfp_id, alert_type, alert_title, alert_message, scheduled_for)
      VALUES (
        NEW.id,
        'deadline_24h',
        'Deadline en 24 horas: ' || NEW.name,
        'El plazo de entrega de la propuesta vence en 24 horas',
        NEW.deadline - INTERVAL '24 hours'
      );
    END IF;

    IF NEW.deadline > NOW() + INTERVAL '6 hours' THEN
      INSERT INTO rfp_alerts (rfp_id, alert_type, alert_title, alert_message, scheduled_for)
      VALUES (
        NEW.id,
        'deadline_6h',
        '⚠️ URGENTE: Deadline en 6 horas: ' || NEW.name,
        'El plazo de entrega de la propuesta vence en 6 horas',
        NEW.deadline - INTERVAL '6 hours'
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS rfp_deadline_alerts ON rfp_analyses;
CREATE TRIGGER rfp_deadline_alerts
  AFTER INSERT OR UPDATE OF deadline ON rfp_analyses
  FOR EACH ROW
  EXECUTE FUNCTION create_deadline_alerts();

-- Vistas
CREATE OR REPLACE VIEW rfp_dashboard_enhanced AS
SELECT
  r.id,
  r.name,
  r.viability,
  r.viability_reason,
  r.status,
  r.deadline,
  r.created_at,
  rs.score_total,
  rs.recommendation,
  COALESCE(
    (SELECT json_agg(json_build_object('id', rt.id, 'name', rt.name, 'color', rt.color))
     FROM rfp_tag_assignments rta
     JOIN rfp_tags rt ON rt.id = rta.tag_id
     WHERE rta.rfp_id = r.id),
    '[]'::json
  ) as tags,
  (SELECT COUNT(*) FROM rfp_requirements WHERE rfp_id = r.id) as requirements_count,
  (SELECT COUNT(*) FROM rfp_comments WHERE rfp_id = r.id) as comments_count,
  (SELECT COUNT(*) FROM rfp_risk_clauses WHERE rfp_id = r.id AND risk_level = 'alto') as high_risk_clauses
FROM rfp_analyses r
LEFT JOIN rfp_scoring rs ON rs.rfp_id = r.id
ORDER BY r.created_at DESC;

CREATE OR REPLACE VIEW answer_library_popular AS
SELECT
  id,
  question_text,
  question_category,
  answer_template,
  keywords,
  usage_count,
  last_used_at,
  created_at
FROM rfp_answer_library
WHERE usage_count > 0
ORDER BY usage_count DESC, last_used_at DESC
LIMIT 50;

-- Datos iniciales
INSERT INTO rfp_tags (name, color, description) VALUES
  ('Cliente VIP', 'purple', 'Cliente estratégico de alto valor'),
  ('Sector Público', 'blue', 'Licitación pública o administración'),
  ('Recurring', 'green', 'Cliente recurrente con historial'),
  ('High Risk', 'red', 'RFP con cláusulas de alto riesgo'),
  ('Quick Win', 'orange', 'Oportunidad rápida de cerrar'),
  ('Strategic', 'pink', 'Proyecto estratégico para la empresa'),
  ('International', 'cyan', 'Proyecto internacional o multinacional')
ON CONFLICT (name) DO NOTHING;

-- Índices adicionales
CREATE INDEX IF NOT EXISTS idx_rfps_deadline ON rfp_analyses(deadline) WHERE deadline IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rfps_status ON rfp_analyses(status);
CREATE INDEX IF NOT EXISTS idx_rfps_viability ON rfp_analyses(viability);
CREATE INDEX IF NOT EXISTS idx_rfp_scoring_total ON rfp_scoring(score_total DESC);
CREATE INDEX IF NOT EXISTS idx_rfp_scoring_recommendation ON rfp_scoring(recommendation);

-- RLS Policies para nuevas tablas
ALTER TABLE rfp_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_tag_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_answer_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_scoring ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_risk_clauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfp_comparisons ENABLE ROW LEVEL SECURITY;

-- Policies simples: todos autenticados pueden todo
CREATE POLICY "Usuarios autenticados pueden ver tags" ON rfp_tags FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear tags" ON rfp_tags FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Usuarios autenticados pueden ver asignaciones" ON rfp_tag_assignments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden asignar tags" ON rfp_tag_assignments FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver requisitos" ON rfp_requirements FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear requisitos" ON rfp_requirements FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver biblioteca" ON rfp_answer_library FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden gestionar biblioteca" ON rfp_answer_library FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver respuestas" ON rfp_answers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear respuestas" ON rfp_answers FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver scoring" ON rfp_scoring FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear scoring" ON rfp_scoring FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver riesgos" ON rfp_risk_clauses FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear riesgos" ON rfp_risk_clauses FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver alertas" ON rfp_alerts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear alertas" ON rfp_alerts FOR ALL TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados pueden ver comparaciones" ON rfp_comparisons FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados pueden crear comparaciones" ON rfp_comparisons FOR ALL TO authenticated USING (true);

-- ============================================================================
-- FIN DE MIGRACIÓN CONSOLIDADA
-- ============================================================================
