import { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { Card, Select, Slider, Row, Col, Statistic, Typography, Tag, Space, Switch, Spin, Collapse, Table, Input, Progress as AntProgress } from 'antd'
import { CloudOutlined, DatabaseOutlined } from '@ant-design/icons'
import ForceGraph2D from 'react-force-graph-2d'
import { fetchGraphData, fetchPaths, fetchPathLatency } from '../utils/apiClient'

const { Title, Text } = Typography

const COLORS = {
  cloud: '#1677ff',
  cloudCurrent: '#52c41a',
  onprem: '#fa8c16',
  onpremNoCrit: '#fadb14',
  cloudNoCrit: '#13c2c2',
  edgeNormal: '#cccccc',
  edgePenalty: '#ff4d4f',
  hlOnprem: '#d4380d',
  hlCloud: '#0050b3',
  hlCurrent: '#237804',
  hlEdge: '#722ed1',
}

const ALGO_LABELS = {
  greedy: 'Greedy',
  impact: 'Por Impacto',
  beam_search: 'Beam Search',
}

const GRAPH_W = 1350
const GRAPH_H = 750

function GraphTab({ plans, baseline, paths: pathsEvaluated, components }) {
  const [selectedAlgo, setSelectedAlgo] = useState('greedy')
  const [currentStep, setCurrentStep] = useState(0)
  const [showOnlyPaths, setShowOnlyPaths] = useState(true)
  const [graphData, setGraphData] = useState(null)
  const [loadingGraph, setLoadingGraph] = useState(false)
  const graphRef = useRef()
  const debounceTimer = useRef(null)
  const fetchId = useRef(0)

  // Path highlight
  const [allPathIds, setAllPathIds] = useState([])
  const [selectedPathId, setSelectedPathId] = useState(null)
  const [pathNodes, setPathNodes] = useState(null)
  const [loadingPathNodes, setLoadingPathNodes] = useState(false)
  const pathFetchId = useRef(0)

  // Layout controls
  const [chargeStrength, setChargeStrength] = useState(-80)
  const [splitMode, setSplitMode] = useState(false)
  const [splitStrength, setSplitStrength] = useState(0.35)
  const [linkOpacity, setLinkOpacity] = useState(0.4)

  const plan = plans?.[selectedAlgo] || []
  const maxSteps = plan.length

  const compToStep = useMemo(() => {
    const map = {}
    if (!plan.length) return map
    for (let i = 0; i < plan.length; i++) {
      for (const c of (plan[i].componentes || [])) { map[c] = i + 1 }
    }
    return map
  }, [plan])

  useEffect(() => {
    if (!plans) return
    fetchPaths().then((paths) => {
      setAllPathIds(paths.map((p) => p.path_id).sort((a, b) => a - b))
    }).catch(() => {})
  }, [plans])

  const prevMigrated = useMemo(() => {
    if (!plan.length || currentStep <= 1) return new Set()
    const set = new Set()
    for (let i = 0; i < currentStep - 1 && i < plan.length; i++) {
      if (plan[i].componentes) { for (const c of plan[i].componentes) set.add(c) }
    }
    return set
  }, [plan, currentStep])

  const currentStepComponents = useMemo(() => {
    if (!plan.length || currentStep === 0) return new Set()
    const idx = currentStep - 1
    if (idx >= plan.length) return new Set()
    return new Set(plan[idx].componentes || [])
  }, [plan, currentStep])

  const migratedComponents = useMemo(() => {
    if (!plan.length || currentStep === 0) return null
    const migrated = []
    for (let i = 0; i < currentStep && i < plan.length; i++) {
      if (plan[i].componentes) { for (const c of plan[i].componentes) migrated.push(c) }
    }
    return migrated
  }, [plan, currentStep])

  const migratedKey = useMemo(() => {
    if (!migratedComponents) return 'baseline'
    return migratedComponents.join(',')
  }, [migratedComponents])

  // Debounce: cargar grafo
  useEffect(() => {
    if (!plans) return
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      const id = ++fetchId.current
      setLoadingGraph(true)
      fetchGraphData(migratedComponents)
        .then((data) => { if (id === fetchId.current) setGraphData(data) })
        .catch((err) => console.error('Error cargando grafo:', err))
        .finally(() => { if (id === fetchId.current) setLoadingGraph(false) })
    }, 500)
    return () => { if (debounceTimer.current) clearTimeout(debounceTimer.current) }
  }, [migratedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selectedPathId) { setPathNodes(null); return }
    const id = ++pathFetchId.current
    setLoadingPathNodes(true)
    fetchPathLatency(selectedPathId, migratedComponents)
      .then((data) => {
        if (id !== pathFetchId.current) return
        if (data && data.nodes) {
          const comps = new Set(data.nodes.map((n) => n.component).filter(Boolean))
          setPathNodes({ components: comps, nodes: data.nodes, latencia: data.latencia, cumple: data.cumple })
        }
      })
      .catch(() => { if (id === pathFetchId.current) setPathNodes(null) })
      .finally(() => { if (id === pathFetchId.current) setLoadingPathNodes(false) })
  }, [selectedPathId, migratedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const highlightComps = useMemo(() => pathNodes?.components || new Set(), [pathNodes])

  const stepStats = useMemo(() => {
    if (currentStep === 0) return { fuera_sla: baseline?.violan || 0, pct: baseline?.pct_cumplen || 0 }
    if (!plan.length) return null
    const idx = Math.min(currentStep - 1, plan.length - 1)
    return { fuera_sla: plan[idx].fuera_sla, pct: plan[idx].pct_cumplen }
  }, [plan, currentStep, baseline])

  const penaltyCount = useMemo(() => graphData ? graphData.links.filter((l) => l.hasPenalty).length : 0, [graphData])
  const cloudCount = useMemo(() => graphData ? graphData.nodes.filter((n) => n.arch === 'cloud').length : 0, [graphData])
  const onpremCount = useMemo(() => graphData ? graphData.nodes.filter((n) => n.arch === 'on-prem').length : 0, [graphData])

  // ---- displayData: deep copy + filter ----
  const displayData = useMemo(() => {
    if (!graphData) return { nodes: [], links: [] }
    let nodes = graphData.nodes.map((n) => ({ ...n }))
    let links = graphData.links.map((l) => ({
      ...l,
      _src: typeof l.source === 'object' ? l.source.id : l.source,
      _tgt: typeof l.target === 'object' ? l.target.id : l.target,
    }))
    if (showOnlyPaths) {
      const pathSet = new Set(nodes.filter((n) => n.in_paths).map((n) => n.id))
      nodes = nodes.filter((n) => pathSet.has(n.id))
      links = links.filter((l) => pathSet.has(l._src) && pathSet.has(l._tgt))
    }
    return { nodes, links }
  }, [graphData, showOnlyPaths])

  const linkId = useCallback((l) => `${l._src || l.source}__${l._tgt || l.target}`, [])

  // ---- Forces ----
  useEffect(() => {
    const fg = graphRef.current
    if (!fg) return
    fg.d3Force('charge')?.strength(chargeStrength)
    fg.d3ReheatSimulation()
  }, [chargeStrength])

  useEffect(() => {
    const fg = graphRef.current
    if (!fg) return
    if (splitMode) {
      // Custom forceX implementation — pushes nodes to left/right based on arch
      const str = splitStrength
      const xTarget = (node) => node.arch === 'cloud' ? GRAPH_W / 2.2 : -GRAPH_W / 2.2
      const force = (alpha) => {
        for (const node of displayData.nodes) {
          const target = xTarget(node)
          node.vx += (target - (node.x || 0)) * str * alpha
        }
      }
      fg.d3Force('splitX', force)
    } else {
      fg.d3Force('splitX', null)
    }
    fg.d3ReheatSimulation()
  }, [splitMode, splitStrength, displayData.nodes])

  // ---- Node paint ----
  const nodeCanvasObject = useCallback((node, ctx, globalScale) => {
    const isInPaths = node.in_paths
    const comp = node.id
    const isCloud = node.arch === 'cloud'
    const isCurrent = currentStepComponents.has(comp)
    const isPrev = prevMigrated.has(comp)
    const isHighlighted = highlightComps.size > 0 && highlightComps.has(comp)
    const isDimmed = highlightComps.size > 0 && !highlightComps.has(comp)

    let color
    if (isHighlighted) {
      color = isCurrent ? COLORS.hlCurrent : (isCloud || isPrev) ? COLORS.hlCloud : COLORS.hlOnprem
    } else if (!isInPaths) {
      color = isCloud ? COLORS.cloudNoCrit : COLORS.onpremNoCrit
    } else {
      color = isCurrent ? COLORS.cloudCurrent : (isCloud || isPrev) ? COLORS.cloud : COLORS.onprem
    }

    const radius = isHighlighted ? 8 : 5
    const alpha = isDimmed ? 0.15 : 1

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()

    if (isHighlighted) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2
      ctx.stroke()
    }

    if (globalScale > 1.8 || isHighlighted) {
      ctx.font = `${isHighlighted ? 'bold ' : ''}${Math.max(10 / globalScale, 2)}px Sans-Serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = isDimmed ? 'rgba(0,0,0,0.15)' : '#333'
      ctx.fillText(comp, node.x, node.y + radius + 1)
    }
    ctx.restore()
  }, [currentStepComponents, prevMigrated, highlightComps])

  const linkColor = useCallback((link) => {
    if (highlightComps.size > 0) {
      const src = typeof link.source === 'object' ? link.source.id : link.source
      const tgt = typeof link.target === 'object' ? link.target.id : link.target
      if (highlightComps.has(src) && highlightComps.has(tgt)) return COLORS.hlEdge
      return `rgba(200,200,200,${linkOpacity * 0.3})`
    }
    return link.hasPenalty ? COLORS.edgePenalty : `rgba(180,180,180,${linkOpacity})`
  }, [highlightComps, linkOpacity])

  const linkWidth = useCallback((link) => {
    if (highlightComps.size > 0) {
      const src = typeof link.source === 'object' ? link.source.id : link.source
      const tgt = typeof link.target === 'object' ? link.target.id : link.target
      if (highlightComps.has(src) && highlightComps.has(tgt)) return 3.5
      return 0.3
    }
    return link.hasPenalty ? 1.2 : 0.6
  }, [highlightComps])

  const linkDash = useCallback((link) => {
    if (highlightComps.size === 0) return null
    const src = typeof link.source === 'object' ? link.source.id : link.source
    const tgt = typeof link.target === 'object' ? link.target.id : link.target
    if (highlightComps.has(src) && highlightComps.has(tgt)) return null
    return [2, 4]
  }, [highlightComps])

  const nodeLabel = useCallback((node) => {
    const step = compToStep[node.id]
    const stepTxt = step ? ` · Migra en paso ${step}` : ''
    return `Componente ${node.id} (${node.arch})${stepTxt}`
  }, [compToStep])

  const graphKey = `graph-${selectedAlgo}-${showOnlyPaths}-${splitMode}`

  // ---- Split mode overlay ----
  const onRenderFramePost = useCallback((ctx, gScale) => {
    if (!splitMode) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const w = ctx.canvas.width
    const h = ctx.canvas.height
    // Background tint
    ctx.fillStyle = 'rgba(250,140,22,0.04)'
    ctx.fillRect(0, 0, w / 2, h)
    ctx.fillStyle = 'rgba(22,119,255,0.04)'
    ctx.fillRect(w / 2, 0, w / 2, h)
    // Divider
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'
    ctx.lineWidth = 2
    ctx.setLineDash([10, 6])
    ctx.beginPath()
    ctx.moveTo(w / 2, 0)
    ctx.lineTo(w / 2, h)
    ctx.stroke()
    ctx.setLineDash([])
    // Labels
    ctx.font = 'bold 20px Sans-Serif'
    ctx.fillStyle = 'rgba(250,140,22,0.35)'
    ctx.textAlign = 'center'
    ctx.fillText('ON-PREM', w * 0.25, 32)
    ctx.fillStyle = 'rgba(22,119,255,0.35)'
    ctx.fillText('CLOUD', w * 0.75, 32)
    ctx.restore()
  }, [splitMode])

  // ---- JSX ----
  if (!plans) {
    return <Card><Text type="secondary">Sube y procesa los datos primero.</Text></Card>
  }

  return (
    <div>
      <Title level={4}>Grafo de componentes</Title>
      <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
        Cada nodo del grafo representa un componente (que puede contener múltiples nodos/métodos).
        Las aristas conectan componentes que se invocan entre sí en los critical paths.
      </Text>

      {/* Controls row */}
      <Card size="small" style={{ marginBottom: 12 }}>
        <Row gutter={[12, 8]} align="middle">
          <Col xs={24} md={5}>
            <Text strong style={{ fontSize: 12 }}>Algoritmo:</Text>
            <Select value={selectedAlgo} onChange={(v) => { setSelectedAlgo(v); setCurrentStep(0); setSelectedPathId(null) }}
              style={{ width: '100%', marginTop: 2 }} size="small"
              options={Object.entries(ALGO_LABELS).map(([k, v]) => ({ value: k, label: v }))} />
          </Col>
          <Col xs={24} md={7}>
            <Text strong style={{ fontSize: 12 }}>Etapa: {currentStep} / {maxSteps}</Text>
            <Slider min={0} max={maxSteps} value={currentStep} onChange={setCurrentStep}
              style={{ margin: '2px 0 0' }} />
          </Col>
          <Col xs={24} md={6}>
            <Text strong style={{ fontSize: 12 }}>Path:</Text>
            <Select value={selectedPathId} onChange={setSelectedPathId} allowClear
              placeholder="Ninguno" style={{ width: '100%', marginTop: 2 }} size="small"
              showSearch optionFilterProp="label"
              options={allPathIds.map((id) => ({ value: id, label: `Path ${id}` }))} />
          </Col>
          <Col xs={12} md={3}>
            <Space direction="vertical" size={0}>
              <Text strong style={{ fontSize: 12 }}>Solo critical paths:</Text>
              <Switch size="small" checked={showOnlyPaths} onChange={setShowOnlyPaths} />
            </Space>
          </Col>
          <Col xs={12} md={3}>
            <Space direction="vertical" size={0}>
              <Text strong style={{ fontSize: 12 }}>Separar On-prem / Cloud:</Text>
              <Switch size="small" checked={splitMode} onChange={setSplitMode} />
            </Space>
          </Col>
        </Row>

        <Row gutter={[12, 8]} align="middle" style={{ marginTop: 8 }}>
          <Col xs={12} md={5}>
            <Text style={{ fontSize: 11 }}>Repulsión: {chargeStrength}</Text>
            <Slider min={-300} max={-10} value={chargeStrength} onChange={setChargeStrength}
              style={{ margin: '0' }} />
          </Col>
          <Col xs={12} md={5}>
            <Text style={{ fontSize: 11 }}>Opacidad links: {linkOpacity.toFixed(2)}</Text>
            <Slider min={0.05} max={1} step={0.05} value={linkOpacity} onChange={setLinkOpacity}
              style={{ margin: '0' }} />
          </Col>
          {splitMode && (
            <Col xs={12} md={5}>
              <Text style={{ fontSize: 11 }}>Fuerza separación: {splitStrength.toFixed(2)}</Text>
              <Slider min={0.05} max={1.0} step={0.05} value={splitStrength} onChange={setSplitStrength}
                style={{ margin: '0' }} />
            </Col>
          )}
          <Col flex="auto" style={{ textAlign: 'right' }}>
            <Space size={12}>
              <Statistic title="On-prem" value={onpremCount} valueStyle={{ fontSize: 16, color: COLORS.onprem }} />
              <Statistic title="Cloud" value={cloudCount} valueStyle={{ fontSize: 16, color: COLORS.cloud }} />
              <Statistic title="Penalizadas" value={penaltyCount} valueStyle={{ fontSize: 16, color: COLORS.edgePenalty }} />
              {stepStats && <Statistic title="Fuera SLA" value={stepStats.fuera_sla} valueStyle={{ fontSize: 16, color: '#cf1322' }} />}
            </Space>
          </Col>
        </Row>
      </Card>

      {/* Etapa info bar */}
      {currentStep > 0 && currentStepComponents.size > 0 && (
        <Card size="small" style={{ marginBottom: 8, background: '#f6ffed', border: '1px solid #b7eb8f' }}>
          <Text strong>Etapa {currentStep}:</Text>{' '}
          <Text>Migrando {currentStepComponents.size} componente{currentStepComponents.size > 1 ? 's' : ''}:</Text>{' '}
          {[...currentStepComponents].map((c) => (
            <Tag key={c} color="green" style={{ margin: '2px' }}>{c}</Tag>
          ))}
        </Card>
      )}

      {/* Path info bar */}
      {selectedPathId && pathNodes && (
        <Card size="small" style={{ marginBottom: 8, background: '#f0f5ff', border: '1px solid #adc6ff' }}>
          <Row align="middle" gutter={12}>
            <Col><Text strong>Path {selectedPathId}</Text></Col>
            <Col><Text>Latencia: {pathNodes.latencia} ms</Text></Col>
            <Col>
              <Tag color={pathNodes.cumple ? 'green' : 'red'}>
                {pathNodes.cumple ? 'Dentro SLA' : 'Fuera SLA'}
              </Tag>
            </Col>
          </Row>
          <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            {pathNodes.nodes.map((n, i) => {
              const comp = n.component
              const isCurr = currentStepComponents.has(comp)
              const isPrev = prevMigrated.has(comp) || n.architecture === 'cloud'
              const c = isCurr ? COLORS.hlCurrent : isPrev ? COLORS.hlCloud : COLORS.hlOnprem
              return (
                <span key={`${n.node}-${i}`} style={{ display: 'inline-flex', alignItems: 'center' }}>
                  {i > 0 && <span style={{ margin: '0 1px', color: '#bbb' }}>→</span>}
                  <Tag style={{ margin: 0, color: '#fff', background: c, border: 'none', fontSize: 11 }}
                    title={`Nodo ${n.node} · Componente ${comp} · ${n.architecture}`}>
                    {n.node} <span style={{ opacity: 0.7, fontSize: 9 }}>({comp})</span>
                  </Tag>
                </span>
              )
            })}
          </div>
          <div style={{ marginTop: 4 }}>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {pathNodes.nodes.length} nodos en {pathNodes.components.size} componentes
            </Text>
          </div>
        </Card>
      )}

      {/* Legend */}
      <div style={{ marginBottom: 6 }}>
        <Space size={12} wrap>
          <span><DatabaseOutlined style={{ color: COLORS.onprem }} /> On-prem (critical)</span>
          <span><CloudOutlined style={{ color: COLORS.cloud }} /> Cloud (critical)</span>
          <span style={{ color: COLORS.cloudCurrent }}>● Migrado esta etapa</span>
          {!showOnlyPaths && <span style={{ color: COLORS.onpremNoCrit }}>● On-prem (no critical)</span>}
          {!showOnlyPaths && <span style={{ color: COLORS.cloudNoCrit }}>● Cloud (no critical)</span>}
          {penaltyCount > 0 && <span style={{ color: COLORS.edgePenalty }}>— Arista con penalización +30ms</span>}
        </Space>
      </div>

      {/* Graph */}
      <div style={{ border: '1px solid #e8e8e8', borderRadius: 8, overflow: 'hidden', position: 'relative' }}>
        {(loadingGraph || loadingPathNodes) && (
          <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 10 }}>
            <Spin size="small" />
          </div>
        )}
        <ForceGraph2D
          key={graphKey}
          ref={graphRef}
          graphData={displayData}
          width={GRAPH_W}
          height={GRAPH_H}
          nodeCanvasObject={nodeCanvasObject}
          nodeLabel={nodeLabel}
          linkColor={linkColor}
          linkWidth={linkWidth}
          linkLineDash={linkDash}
          linkCurvature={0.15}
          linkDirectionalParticles={0}
          linkId={linkId}
          cooldownTicks={80}
          onRenderFramePost={onRenderFramePost}
        />
      </div>

      {/* Paths & Components panels */}
      <Collapse
        style={{ marginTop: 16 }}
        items={[
          {
            key: 'paths',
            label: `Critical Paths (${pathsEvaluated?.length || 0})`,
            children: <PathsPanel
              paths={pathsEvaluated}
              selectedPathId={selectedPathId}
              onSelectPath={setSelectedPathId}
            />,
          },
          {
            key: 'components',
            label: `Componentes (${components?.length || 0})`,
            children: <ComponentsPanel components={components} />,
          },
        ]}
      />
    </div>
  )
}

export default GraphTab

/* ---- Inline sub-components ---- */

function PathsPanel({ paths, selectedPathId, onSelectPath }) {
  const [onlyFueraSLA, setOnlyFueraSLA] = useState(false)
  const [search, setSearch] = useState('')

  const filtered = useMemo(() => {
    let data = paths || []
    if (onlyFueraSLA) data = data.filter(p => !p.cumple)
    if (search) data = data.filter(p => String(p.path_id).includes(search))
    return data
  }, [paths, onlyFueraSLA, search])

  const maxLatencia = useMemo(() => {
    if (!paths || paths.length === 0) return 800
    return Math.max(...paths.map(p => p.latencia))
  }, [paths])

  const getColor = (lat) => {
    if (lat <= 150) return '#52c41a'
    if (lat <= 300) return '#faad14'
    return '#ff4d4f'
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 16, marginBottom: 12, alignItems: 'center' }}>
        <Input.Search placeholder="Buscar por Path ID" onChange={e => setSearch(e.target.value)}
          style={{ width: 200 }} allowClear size="small" />
        <span style={{ fontSize: 12 }}>Solo fuera de SLA:</span>
        <Switch size="small" checked={onlyFueraSLA} onChange={setOnlyFueraSLA} />
        <Tag>{filtered.length} paths</Tag>
      </div>
      <Table
        dataSource={filtered}
        rowKey="path_id"
        size="small"
        pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50] }}
        onRow={(record) => ({
          onClick: () => onSelectPath(record.path_id),
          style: record.path_id === selectedPathId
            ? { background: '#e6f4ff', cursor: 'pointer' }
            : { cursor: 'pointer' },
        })}
        columns={[
          { title: 'Path ID', dataIndex: 'path_id', sorter: (a, b) => a.path_id - b.path_id, width: 90 },
          {
            title: 'Latencia (ms)', dataIndex: 'latencia', sorter: (a, b) => a.latencia - b.latencia,
            defaultSortOrder: 'descend', width: 260,
            render: (lat) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AntProgress percent={Math.min((lat / maxLatencia) * 100, 100)}
                  strokeColor={getColor(lat)} showInfo={false} size="small" style={{ flex: 1 }} />
                <span style={{ minWidth: 55, textAlign: 'right', color: getColor(lat), fontWeight: 600, fontSize: 12 }}>
                  {lat} ms
                </span>
              </div>
            ),
          },
          {
            title: 'Estado', dataIndex: 'cumple', width: 110,
            filters: [{ text: 'Dentro SLA', value: true }, { text: 'Fuera SLA', value: false }],
            onFilter: (value, record) => record.cumple === value,
            render: (cumple) => <Tag color={cumple ? 'green' : 'red'}>{cumple ? 'OK' : 'Fuera SLA'}</Tag>,
          },
        ]}
      />
    </div>
  )
}

function ComponentsPanel({ components }) {
  const stats = useMemo(() => {
    const onPrem = (components || []).filter(c => c.architecture === 'on-prem')
    const cloud = (components || []).filter(c => c.architecture === 'cloud')
    const inPaths = (components || []).filter(c => c.in_critical_paths)
    return { onPrem: onPrem.length, cloud: cloud.length, total: (components || []).length, inPaths: inPaths.length }
  }, [components])

  return (
    <div>
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={6}><Statistic title="Total" value={stats.total} /></Col>
        <Col xs={6}><Statistic title="On-Prem" value={stats.onPrem} valueStyle={{ color: '#fa8c16' }} prefix={<DatabaseOutlined />} /></Col>
        <Col xs={6}><Statistic title="Cloud" value={stats.cloud} valueStyle={{ color: '#1677ff' }} prefix={<CloudOutlined />} /></Col>
        <Col xs={6}><Statistic title="En paths" value={stats.inPaths} /></Col>
      </Row>
      <Table
        dataSource={components || []}
        rowKey="component"
        size="small"
        pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50] }}
        columns={[
          { title: 'Componente', dataIndex: 'component', sorter: (a, b) => a.component.localeCompare(b.component) },
          {
            title: 'Arquitectura', dataIndex: 'architecture', width: 130,
            filters: [{ text: 'On-Prem', value: 'on-prem' }, { text: 'Cloud', value: 'cloud' }],
            onFilter: (value, record) => record.architecture === value,
            render: (arch) => arch === 'cloud'
              ? <Tag icon={<CloudOutlined />} color="blue">Cloud</Tag>
              : <Tag icon={<DatabaseOutlined />} color="orange">On-Prem</Tag>,
          },
          {
            title: 'En paths', dataIndex: 'in_critical_paths', width: 90,
            render: (v) => v ? <Tag color="blue">Sí</Tag> : <Tag>No</Tag>,
            filters: [{ text: 'Sí', value: true }, { text: 'No', value: false }],
            onFilter: (value, record) => record.in_critical_paths === value,
          },
        ]}
      />
    </div>
  )
}
