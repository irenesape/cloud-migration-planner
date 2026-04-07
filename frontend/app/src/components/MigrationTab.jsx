import { useState, useMemo } from 'react'
import { Card, Slider, Switch, Typography, Row, Col, Statistic, Space, Select, Tag, Table, Collapse } from 'antd'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ReferenceLine, ResponsiveContainer
} from 'recharts'

const { Title, Text } = Typography

const COLORS = {
  greedy: '#1677ff',
  impact: '#fa8c16',
  beam_search: '#52c41a',
}
const LABELS = {
  greedy: 'Greedy',
  impact: 'Por Impacto',
  beam_search: 'Beam Search',
}

function MigrationTab({ plans, strategies, baseline }) {
  const [step, setStep] = useState(0)
  const [showAll, setShowAll] = useState(true)
  const [selectedStrategy, setSelectedStrategy] = useState('greedy')

  const availableStrategies = useMemo(() => {
    if (!plans) return []
    return Object.keys(plans)
  }, [plans])

  const maxSteps = useMemo(() => {
    if (!plans) return 0
    return Math.max(...Object.values(plans).map(p => p.length))
  }, [plans])

  const chartData = useMemo(() => {
    if (!plans) return []
    const maxLen = Math.max(...Object.values(plans).map(p => p.length))
    const data = []
    for (let i = 0; i < maxLen; i++) {
      const point = { paso: i + 1 }
      for (const [name, rows] of Object.entries(plans)) {
        if (i < rows.length) {
          point[name] = rows[i].fuera_sla
          point[`${name}_batch`] = rows[i].componentes?.length || 0
        }
      }
      data.push(point)
    }
    return data
  }, [plans])

  const currentStats = useMemo(() => {
    if (!plans || !plans[selectedStrategy]) return null
    const plan = plans[selectedStrategy]
    if (step === 0) {
      return { fuera_sla: baseline?.violan || 0, pct: baseline?.pct_cumplen || 0 }
    }
    const idx = Math.min(step - 1, plan.length - 1)
    return { fuera_sla: plan[idx].fuera_sla, pct: plan[idx].pct_cumplen }
  }, [plans, step, selectedStrategy, baseline])

  // Determinar la mejor estrategia por menor pico
  const bestStrategy = useMemo(() => {
    if (!strategies?.estrategias) return null
    const entries = Object.entries(strategies.estrategias)
    if (!entries.length) return null
    return entries.reduce((best, [name, data]) =>
      data.max_violadores_durante < best[1].max_violadores_durante ? [name, data] : best
    )[0]
  }, [strategies])

  if (!plans) return <p>Sube y procesa los archivos en la pestaña «Carga de datos» para ver la simulación de migración.</p>

  return (
    <div>
      <Title level={4}>Comparación de Algoritmos de Migración</Title>
      <Text type="secondary">
        Tres estrategias ejecutadas con batches de tamaño variable (máx 5) por etapa.
        Cada algoritmo decide cuántos componentes migrar en cada paso para minimizar los picos de latencia.
        Penalización +30ms por cada arista que cruza arquitecturas (cloud↔on-prem).
      </Text>

      {/* Resumen comparativo */}
      <Row gutter={[16, 16]} style={{ marginTop: 16, marginBottom: 24 }}>
        {availableStrategies.map((name) => {
          const s = strategies?.estrategias?.[name]
          if (!s) return null
          const isBest = name === bestStrategy
          return (
            <Col xs={24} md={8} key={name}>
              <Card
                title={
                  <span>
                    <span style={{ color: COLORS[name], fontWeight: 700 }}>●</span>{' '}
                    {LABELS[name] || name}
                    {isBest && <Tag color="green" style={{ marginLeft: 8 }}>Menor pico</Tag>}
                  </span>
                }
                style={isBest ? { borderColor: '#52c41a', borderWidth: 2 } : {}}
                size="small"
              >
                <Row gutter={8}>
                  <Col span={12}><Statistic title="Pasos" value={s.n_pasos} /></Col>
                  <Col span={12}>
                    <Statistic title="Fuera SLA final" value={s.violadores_final}
                      valueStyle={{ color: '#3f8600' }} />
                  </Col>
                </Row>
                <Row gutter={8} style={{ marginTop: 8 }}>
                  <Col span={12}>
                    <Statistic title="Pico fuera SLA" value={s.max_violadores_durante}
                      valueStyle={{ color: '#cf1322' }} />
                  </Col>
                  <Col span={12}>
                    <Statistic title="Tiempo" value={s.tiempo_calculo_s} suffix="s" precision={1} />
                  </Col>
                </Row>
              </Card>
            </Col>
          )
        })}
      </Row>

      {/* Controles */}
      <Card style={{ marginBottom: 24 }}>
        <Row gutter={16} align="middle" style={{ marginBottom: 16 }}>
          <Col xs={24} md={6}>
            <Text strong>Estrategia activa:</Text>
            <Select value={selectedStrategy} onChange={setSelectedStrategy}
              style={{ width: '100%', marginTop: 4 }}
              options={availableStrategies.map((s) => ({ value: s, label: LABELS[s] || s }))}
            />
          </Col>
          <Col xs={24} md={12}>
            <Text strong>Avanzar migración:</Text>
            <Slider min={0} max={maxSteps} value={step} onChange={setStep}
              style={{ marginTop: 4 }}
              tooltip={{ formatter: v => `Paso ${v}` }} />
          </Col>
          <Col xs={24} md={6}>
            <Space>
              <Text strong>Comparar todas:</Text>
              <Switch checked={showAll} onChange={setShowAll} />
            </Space>
          </Col>
        </Row>

        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col span={8}>
            <Statistic title="Paso actual" value={step} suffix={`/ ${maxSteps}`} />
          </Col>
          <Col span={8}>
            <Statistic title="Fuera de SLA" value={currentStats?.fuera_sla ?? '-'}
              valueStyle={{ color: '#cf1322' }} />
          </Col>
          <Col span={8}>
            <Statistic title="Cumplimiento SLA" value={currentStats?.pct ?? '-'}
              suffix="%" valueStyle={{ color: '#3f8600' }} />
          </Col>
        </Row>

        <Text strong style={{ display: 'block', marginBottom: 8 }}>Paths fuera de SLA por etapa</Text>
        <ResponsiveContainer width="100%" height={400}>
          <LineChart data={chartData} margin={{ left: 10, right: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="paso" />
            <YAxis />
            <Tooltip
              formatter={(value, name) => [value, LABELS[name] || name]}
              labelFormatter={(label) => `Paso ${label}`}
            />
            <Legend />
            <ReferenceLine y={baseline?.violan || 0} stroke="#ff4d4f" strokeDasharray="5 5"
              label={{ value: `Baseline (${baseline?.violan || 0})`, position: 'right' }} />
            {showAll ? (
              Object.keys(plans).map(name => (
                <Line key={name} type="monotone" dataKey={name}
                  stroke={COLORS[name]} strokeWidth={name === selectedStrategy ? 3 : 1.5}
                  dot={false} name={LABELS[name] || name}
                  opacity={name === selectedStrategy ? 1 : 0.6} />
              ))
            ) : (
              <Line type="monotone" dataKey={selectedStrategy}
                stroke={COLORS[selectedStrategy]} strokeWidth={3}
                dot={false} name={LABELS[selectedStrategy]} />
            )}
            {step > 0 && (
              <ReferenceLine x={step} stroke="#1677ff" strokeWidth={2}
                label={{ value: `Paso ${step}`, position: 'top' }} />
            )}
          </LineChart>
        </ResponsiveContainer>

        <div style={{ marginTop: 32 }}>
          <Text strong>Componentes migrados por etapa</Text>
          <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
            Valores menores a 5 = el algoritmo decidió migrar menos para reducir picos.
          </Text>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartData} margin={{ left: 10, right: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="paso" />
              <YAxis domain={[0, 6]} ticks={[0, 1, 2, 3, 4, 5]} />
              <Tooltip
                formatter={(value, name) => {
                  const algoName = name.replace('_batch', '')
                  return [value, LABELS[algoName] || algoName]
                }}
                labelFormatter={(label) => `Paso ${label}`}
              />
              <Legend formatter={(name) => {
                const algoName = name.replace('_batch', '')
                return LABELS[algoName] || algoName
              }} />
              <ReferenceLine y={5} stroke="#999" strokeDasharray="5 5"
                label={{ value: 'Máx 5', position: 'right' }} />
              {showAll ? (
                Object.keys(plans).map(name => (
                  <Line key={`${name}_batch`} type="stepAfter" dataKey={`${name}_batch`}
                    stroke={COLORS[name]} strokeWidth={name === selectedStrategy ? 2.5 : 1.5}
                    dot={false} name={`${name}_batch`}
                    opacity={name === selectedStrategy ? 1 : 0.5} />
                ))
              ) : (
                <Line type="stepAfter" dataKey={`${selectedStrategy}_batch`}
                  stroke={COLORS[selectedStrategy]} strokeWidth={2.5}
                  dot={false} name={`${selectedStrategy}_batch`} />
              )}
              {step > 0 && (
                <ReferenceLine x={step} stroke="#1677ff" strokeWidth={2}
                  label={{ value: `Paso ${step}`, position: 'top' }} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Tabla de detalle por paso */}
      <Card title="Detalle por etapa" style={{ marginBottom: 24 }}>
        <Table
          dataSource={(plans[selectedStrategy] || []).map((p) => ({
            key: p.paso,
            paso: p.paso,
            componentes: p.componentes,
            n_componentes: p.componentes?.length || 0,
            fuera_sla: p.fuera_sla,
            latencia_max: p.latencia_max || 0,
            pct_cumplen: p.pct_cumplen,
          }))}
          columns={[
            { title: 'Paso', dataIndex: 'paso', width: 70, sorter: (a, b) => a.paso - b.paso },
            { title: 'Componentes', dataIndex: 'n_componentes', width: 110 },
            {
              title: 'Fuera SLA', dataIndex: 'fuera_sla', width: 100,
              render: (v) => <span style={{ color: '#cf1322', fontWeight: 600 }}>{v}</span>,
              sorter: (a, b) => a.fuera_sla - b.fuera_sla,
            },
            {
              title: 'Lat. máx (ms)', dataIndex: 'latencia_max', width: 120,
              render: (v) => <span style={{ color: v > 150 ? '#cf1322' : '#3f8600', fontWeight: 600 }}>{Math.round(v)}</span>,
              sorter: (a, b) => a.latencia_max - b.latencia_max,
            },
            {
              title: '% Cumplimiento', dataIndex: 'pct_cumplen', width: 130,
              render: (v) => <span style={{ color: '#3f8600' }}>{v}%</span>,
              sorter: (a, b) => a.pct_cumplen - b.pct_cumplen,
            },
            {
              title: 'Componentes migrados', dataIndex: 'componentes',
              render: (comps) => (
                <Space wrap size={[4, 4]}>
                  {(comps || []).map((c) => <Tag key={c} color="blue">{c}</Tag>)}
                </Space>
              ),
            },
          ]}
          pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: ['10', '20', '50', '100'] }}
          size="small"
          scroll={{ x: 800 }}
        />
      </Card>

      {/* Resumen de componentes migrados hasta el paso seleccionado */}
      {step > 0 && plans[selectedStrategy] && (
        <Card title={`Componentes migrados hasta el paso ${step}`} size="small">
          <Space wrap size={[4, 4]}>
            {plans[selectedStrategy]
              .filter((p) => p.paso <= step)
              .flatMap((p) => p.componentes || [])
              .map((c) => <Tag key={c} color="geekblue">{c}</Tag>)}
          </Space>
          <div style={{ marginTop: 12 }}>
            <Text type="secondary">
              Total: {plans[selectedStrategy].filter((p) => p.paso <= step).flatMap((p) => p.componentes || []).length} componentes migrados
            </Text>
          </div>
        </Card>
      )}
    </div>
  )
}

export default MigrationTab
