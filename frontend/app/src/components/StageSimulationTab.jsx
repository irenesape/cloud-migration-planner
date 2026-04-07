import { useState, useMemo, useEffect, useRef } from 'react'
import {
  Card, Button, Select, Typography, Row, Col,
  Statistic, Progress, Tag, Space, Empty, Spin
} from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { evaluateWithMigrated, fetchPathLatency, fetchPaths } from '../utils/apiClient'

const { Title, Text } = Typography

const ALGO_LABELS = {
  greedy: 'Greedy',
  impact: 'Por Impacto',
  beam_search: 'Beam Search',
}

function StageSimulationTab({ plans, baseline, components }) {
  const [selectedAlgo, setSelectedAlgo] = useState('greedy')
  const [currentStage, setCurrentStage] = useState(0)
  const [selectedPathId, setSelectedPathId] = useState(null)

  // API results
  const [slaStats, setSlaStats] = useState(null)
  const [pathLatency, setPathLatency] = useState(null)
  const [loadingSla, setLoadingSla] = useState(false)
  const [loadingPath, setLoadingPath] = useState(false)
  const [allPathIds, setAllPathIds] = useState([])

  const lastSlaKey = useRef('')
  const lastPathKey = useRef('')

  const hasData = plans && Object.keys(plans).length > 0

  // Plan del algoritmo seleccionado
  const plan = useMemo(() => plans?.[selectedAlgo] || [], [plans, selectedAlgo])
  const totalStages = plan.length

  // Componentes on-prem totales
  const onpremCount = useMemo(() =>
    (components || []).filter(c => c.architecture === 'on-prem' && c.in_critical_paths).length
  , [components])

  // Componentes migrados hasta la etapa actual (acumulado del plan real)
  const migratedComponents = useMemo(() => {
    if (currentStage === 0 || !plan.length) return []
    const migrated = []
    for (let i = 0; i < currentStage && i < plan.length; i++) {
      if (plan[i].componentes) migrated.push(...plan[i].componentes)
    }
    return migrated
  }, [plan, currentStage])

  const migratedKey = useMemo(() => migratedComponents.join(','), [migratedComponents])

  // Componentes de la etapa actual
  const currentStageComponents = useMemo(() => {
    if (currentStage === 0 || !plan.length) return []
    const idx = currentStage - 1
    if (idx >= plan.length) return []
    return plan[idx].componentes || []
  }, [plan, currentStage])

  // Stats del plan en la etapa actual
  const planStepStats = useMemo(() => {
    if (currentStage === 0) {
      return { fuera_sla: baseline?.violan || 0, pct: baseline?.pct_cumplen || 0, latencia_max: 0 }
    }
    if (!plan.length) return null
    const idx = Math.min(currentStage - 1, plan.length - 1)
    const step = plan[idx]
    return {
      fuera_sla: step.fuera_sla,
      pct: step.pct_cumplen,
      latencia_max: step.latencia_max || 0,
    }
  }, [plan, currentStage, baseline])

  const migrationPercent = useMemo(() => {
    if (!onpremCount) return 0
    return Math.round((migratedComponents.length / onpremCount) * 100)
  }, [migratedComponents, onpremCount])

  // Cargar path IDs
  useEffect(() => {
    if (!hasData) return
    fetchPaths().then((paths) => {
      const ids = paths.map((p) => p.path_id).sort((a, b) => a - b)
      setAllPathIds(ids)
      if (ids.length > 0 && !selectedPathId) setSelectedPathId(ids[0])
    }).catch((err) => console.error('Error cargando paths:', err))
  }, [hasData]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reset etapa al cambiar algoritmo
  useEffect(() => {
    setCurrentStage(0)
    setSlaStats(null)
    setLoadingSla(false)
    lastSlaKey.current = ''
  }, [selectedAlgo])

  // Evaluar SLA real en backend
  useEffect(() => {
    if (currentStage === 0) { setSlaStats(null); return }
    const key = `sla-${selectedAlgo}-${migratedKey}`
    if (lastSlaKey.current === key) return
    lastSlaKey.current = key

    let cancelled = false
    setLoadingSla(true)
    evaluateWithMigrated(migratedComponents)
      .then((result) => { if (!cancelled) setSlaStats(result) })
      .catch((err) => console.error('Error evaluando SLA:', err))
      .finally(() => { if (!cancelled) setLoadingSla(false) })
    return () => { cancelled = true }
  }, [currentStage, selectedAlgo, migratedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Evaluar path seleccionado
  useEffect(() => {
    if (!selectedPathId) { setPathLatency(null); return }
    const key = `path-${selectedPathId}-${selectedAlgo}-${migratedKey}`
    if (lastPathKey.current === key) return
    lastPathKey.current = key

    let cancelled = false
    setLoadingPath(true)
    fetchPathLatency(selectedPathId, currentStage > 0 ? migratedComponents : null)
      .then((result) => { if (!cancelled) setPathLatency(result) })
      .catch((err) => console.error('Error obteniendo latencia:', err))
      .finally(() => { if (!cancelled) setLoadingPath(false) })
    return () => { cancelled = true }
  }, [selectedPathId, currentStage, selectedAlgo, migratedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasData) {
    return (
      <div>
        <Title level={4}>Simulación visual por etapas</Title>
        <Empty description="Sube y procesa los archivos en la pestaña «Carga de datos» para usar la simulación." />
      </div>
    )
  }

  return (
    <div>
      <Title level={4}>Simulación visual por etapas</Title>
      <Text type="secondary">
        Simula la migración paso a paso según el plan generado por cada algoritmo.
        Cada etapa migra el número de componentes que el algoritmo decidió como óptimo.
        La evaluación se hace en el backend con la penalización +30ms real.
      </Text>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={12} md={4}><Card><Statistic title="Componentes on-prem" value={onpremCount} /></Card></Col>
        <Col xs={12} md={4}><Card><Statistic title="Etapas totales" value={totalStages} /></Card></Col>
        <Col xs={12} md={4}><Card><Statistic title="Etapa actual" value={currentStage} suffix={`/ ${totalStages}`} /></Card></Col>
        <Col xs={12} md={4}><Card><Statistic title="Migrados" value={migratedComponents.length} /></Card></Col>
        <Col xs={12} md={4}><Card><Statistic title="En esta etapa" value={currentStageComponents.length} /></Card></Col>
        <Col xs={12} md={4}><Card><Statistic title="Pendientes" value={onpremCount - migratedComponents.length} /></Card></Col>
      </Row>

      <Card style={{ marginTop: 16 }}>
        <Row gutter={16} align="middle">
          <Col xs={12} md={6}>
            <Text strong>Algoritmo</Text>
            <Select value={selectedAlgo} onChange={setSelectedAlgo}
              style={{ width: '100%', marginTop: 4 }}
              options={Object.keys(plans).map((k) => ({ value: k, label: ALGO_LABELS[k] || k }))} />
          </Col>
          <Col xs={12} md={6}>
            <Text strong>Path a consultar</Text>
            <Select value={selectedPathId} onChange={setSelectedPathId}
              style={{ width: '100%', marginTop: 4 }}
              showSearch placeholder="Seleccionar path"
              options={allPathIds.map((id) => ({ value: id, label: `Path ${id}` }))} />
          </Col>
          <Col xs={24} md={12}>
            <Space style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}>
              <Button icon={<LeftOutlined />} onClick={() => setCurrentStage((s) => Math.max(s - 1, 0))}
                disabled={currentStage === 0}>Anterior</Button>
              <div style={{ textAlign: 'center', minWidth: 200 }}>
                <div><Text strong>Etapa {currentStage}</Text></div>
                <Text type="secondary">
                  {currentStage === 0
                    ? 'Todo on-prem (baseline)'
                    : `${currentStageComponents.length} componentes en esta etapa`}
                </Text>
              </div>
              <Button icon={<RightOutlined />} onClick={() => setCurrentStage((s) => Math.min(s + 1, totalStages))}
                disabled={currentStage >= totalStages}>Siguiente</Button>
            </Space>
          </Col>
        </Row>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text>Progreso de migración</Text><Text strong>{migrationPercent}%</Text>
          </div>
          <Progress percent={migrationPercent} showInfo={false} strokeColor="#1677ff" />
        </div>

        {/* Stats del plan (precalculados por el algoritmo) */}
        {currentStage > 0 && planStepStats && (
          <Row gutter={[16, 8]} style={{ marginTop: 16 }}>
            <Col xs={12} md={6}>
              <Statistic title="Fuera SLA (plan)" value={planStepStats.fuera_sla}
                valueStyle={{ color: '#cf1322' }} />
            </Col>
            <Col xs={12} md={6}>
              <Statistic title="Cumplimiento (plan)" value={planStepStats.pct}
                suffix="%" valueStyle={{ color: planStepStats.pct >= 70 ? '#3f8600' : '#cf1322' }} />
            </Col>
            {planStepStats.latencia_max > 0 && (
              <Col xs={12} md={6}>
                <Statistic title="Latencia máx (plan)" value={Math.round(planStepStats.latencia_max)}
                  suffix="ms" valueStyle={{ color: planStepStats.latencia_max > 150 ? '#cf1322' : '#3f8600' }} />
              </Col>
            )}
            <Col xs={12} md={6}>
              <Statistic title="Migrados" value={migratedComponents.length}
                suffix={`/ ${onpremCount}`} />
            </Col>
          </Row>
        )}

        {/* Baseline en etapa 0 */}
        {currentStage === 0 && baseline && (
          <Row gutter={[16, 8]} style={{ marginTop: 16 }}>
            <Col xs={12} md={6}>
              <Statistic title="Fuera SLA (baseline)" value={baseline.violan}
                valueStyle={{ color: '#cf1322' }} />
            </Col>
            <Col xs={12} md={6}>
              <Statistic title="Cumplimiento (baseline)" value={baseline.pct_cumplen}
                suffix="%" valueStyle={{ color: baseline.pct_cumplen >= 70 ? '#3f8600' : '#cf1322' }} />
            </Col>
            <Col xs={12} md={6}>
              <Statistic title="Componentes a migrar" value={onpremCount} />
            </Col>
          </Row>
        )}

        {/* Stats reales del backend */}
        {currentStage > 0 && loadingSla && <Spin style={{ marginTop: 16 }} />}
        {currentStage > 0 && slaStats && !loadingSla && (
          <Row gutter={[16, 8]} style={{ marginTop: 12, padding: '8px 0', borderTop: '1px solid #f0f0f0' }}>
            <Col span={24}><Text type="secondary" style={{ fontSize: 12 }}>Verificación backend:</Text></Col>
            <Col xs={12} md={6}>
              <Statistic title="Paths dentro SLA" value={slaStats.cumplen}
                valueStyle={{ color: '#3f8600' }} suffix={`/ ${slaStats.total}`} />
            </Col>
            <Col xs={12} md={6}>
              <Statistic title="Paths fuera SLA" value={slaStats.violan}
                valueStyle={{ color: '#cf1322' }} />
            </Col>
            <Col xs={12} md={6}>
              <Statistic title="Cumplimiento" value={slaStats.pct_cumplen}
                suffix="%" valueStyle={{ color: slaStats.pct_cumplen >= 70 ? '#3f8600' : '#cf1322' }} />
            </Col>
          </Row>
        )}
      </Card>

      {/* Componentes migrados en esta etapa */}
      {currentStage > 0 && currentStageComponents.length > 0 && (
        <Card size="small" style={{ marginTop: 12, background: '#f6ffed', border: '1px solid #b7eb8f' }}>
          <Text strong>Etapa {currentStage}:</Text>{' '}
          <Text>{currentStageComponents.length} componente{currentStageComponents.length > 1 ? 's' : ''} migrado{currentStageComponents.length > 1 ? 's' : ''}:</Text>
          <div style={{ marginTop: 8 }}>
            <Space wrap size={[4, 4]}>
              {currentStageComponents.map((c) => <Tag key={c} color="green">{c}</Tag>)}
            </Space>
          </div>
        </Card>
      )}

      <Card title="Path seleccionado" style={{ marginTop: 16 }}>
        {loadingPath && <Spin />}
        {pathLatency && !loadingPath && (
          <>
            <Row gutter={[16, 8]}>
              <Col xs={12} md={6}>
                <Statistic title="Path ID" value={pathLatency.path_id} />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="Latencia total" value={pathLatency.latencia}
                  suffix="ms" valueStyle={{ color: pathLatency.cumple ? '#3f8600' : '#cf1322' }} />
              </Col>
              <Col xs={12} md={6}>
                <Tag color={pathLatency.cumple ? 'green' : 'red'}
                  style={{ marginTop: 8, fontSize: 14, padding: '4px 12px' }}>
                  {pathLatency.cumple ? 'Dentro de SLA' : 'Fuera de SLA (>150ms)'}
                </Tag>
              </Col>
            </Row>

            {pathLatency.nodes && pathLatency.nodes.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <Text strong>Nodos del path (en orden de invocación):</Text>
                <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {pathLatency.nodes.map((n, i) => {
                    const comp = n.component
                    const isCurrentStage = currentStageComponents.includes(comp)
                    const isPrevMigrated = !isCurrentStage && migratedComponents.includes(comp)
                    let color
                    if (isCurrentStage) {
                      color = '#52c41a'
                    } else if (isPrevMigrated || n.architecture === 'cloud') {
                      color = '#1677ff'
                    } else {
                      color = '#fa8c16'
                    }
                    return (
                      <span key={`${n.node}-${i}`} style={{ display: 'inline-flex', alignItems: 'center' }}>
                        {i > 0 && <span style={{ margin: '0 2px', color: '#ccc' }}>→</span>}
                        <Tag color={color} style={{ margin: 0 }}
                          title={`Nodo ${n.node} · Componente ${comp} · ${n.architecture}`}>
                          {n.node} <span style={{ opacity: 0.7, fontSize: 10 }}>({comp})</span>
                        </Tag>
                      </span>
                    )
                  })}
                </div>
                <div style={{ marginTop: 8 }}>
                  <Space size={16}>
                    <span><Tag color="#fa8c16" style={{ margin: 0 }} /> On-prem</span>
                    <span><Tag color="#1677ff" style={{ margin: 0 }} /> Cloud (migrado antes)</span>
                    <span><Tag color="#52c41a" style={{ margin: 0 }} /> Cloud (esta etapa)</span>
                  </Space>
                </div>
              </div>
            )}
          </>
        )}
        {!pathLatency && !loadingPath && (
          <Empty description="Selecciona un path y avanza etapas para ver su latencia." />
        )}
      </Card>
    </div>
  )
}

export default StageSimulationTab
