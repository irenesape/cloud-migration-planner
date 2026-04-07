import { useState, useCallback, useEffect, useRef } from 'react'
import { ConfigProvider, Tabs, Layout, Typography, theme, Spin, Alert, Progress, Button } from 'antd'
import {
  SwapOutlined,
  UploadOutlined, ExperimentOutlined,
  ApartmentOutlined, ExportOutlined, HistoryOutlined, LogoutOutlined
} from '@ant-design/icons'
import MigrationTab from './components/MigrationTab'
import DataUploadTab from './components/DataUploadTab'
import StageSimulationTab from './components/StageSimulationTab'
import GraphTab from './components/GraphTab'
import ExportTab from './components/ExportTab'
import HistoryTab from './components/HistoryTab'
import LoginPage from './components/LoginPage'
import { fetchAllResults, fetchProgress, hasToken, clearToken } from './utils/apiClient'

const { Header, Content } = Layout
const { Title } = Typography

function App() {
  const [authenticated, setAuthenticated] = useState(hasToken())
  const [baseline, setBaseline] = useState(null)
  const [pathsEvaluated, setPathsEvaluated] = useState([])
  const [components, setComponents] = useState([])
  const [plans, setPlans] = useState(null)
  const [strategies, setStrategies] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Progreso del procesamiento
  const [processing, setProcessing] = useState(false)
  const [progressInfo, setProgressInfo] = useState({ step: '', percent: 0 })
  const pollRef = useRef(null)

  // Escuchar expiración de token
  useEffect(() => {
    const handler = () => setAuthenticated(false)
    window.addEventListener('auth:expired', handler)
    return () => window.removeEventListener('auth:expired', handler)
  }, [])

  const handleLogout = useCallback(() => {
    clearToken()
    setAuthenticated(false)
  }, [])

  const applyResults = useCallback((results) => {
    if (!results || results.ready === false) return false
    setBaseline(results.baseline)
    setPathsEvaluated(results.paths || [])
    setComponents(results.components || [])
    if (results.algorithms) {
      const newPlans = {}
      const newStrategies = { estrategias: {} }
      for (const [name, data] of Object.entries(results.algorithms)) {
        newPlans[name] = data.plan
        newStrategies.estrategias[name] = {
          n_pasos: data.n_pasos,
          violadores_final: data.violadores_final,
          max_violadores_durante: data.max_violadores_durante,
          pico_latencia_max: data.pico_latencia_max || 0,
          tiempo_calculo_s: data.tiempo_calculo_s,
        }
      }
      setPlans(newPlans)
      setStrategies(newStrategies)
    }
    return true
  }, [])

  // Polling de progreso
  const startPolling = useCallback(() => {
    if (pollRef.current) return
    setProcessing(true)
    pollRef.current = setInterval(async () => {
      try {
        const p = await fetchProgress()
        setProgressInfo({ step: p.step, percent: p.percent })

        if (p.status === 'done') {
          clearInterval(pollRef.current)
          pollRef.current = null
          setProcessing(false)
          // Cargar resultados
          const results = await fetchAllResults()
          applyResults(results)
        } else if (p.status === 'error') {
          clearInterval(pollRef.current)
          pollRef.current = null
          setProcessing(false)
          setError(p.error || 'Error en el procesamiento')
        }
      } catch {
        // Si falla el poll, seguir intentando
      }
    }, 5000)
  }, [applyResults])

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  // Al montar: comprobar si hay datos o si hay un procesamiento en curso
  useEffect(() => {
    let cancelled = false
    async function tryLoad() {
      try {
        // Primero comprobar si hay procesamiento en curso
        const p = await fetchProgress()
        if (!cancelled && p.status === 'processing') {
          setLoading(false)
          startPolling()
          return
        }
        // Si no, intentar cargar resultados
        const results = await fetchAllResults()
        if (!cancelled && results && results.ready !== false) {
          applyResults(results)
        }
      } catch {
        // Backend no disponible
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    tryLoad()
    return () => { cancelled = true; stopPolling() }
  }, [applyResults, startPolling, stopPolling])

  // Cuando DataUploadTab envia datos al backend
  const handleUploadStarted = useCallback(() => {
    setError(null)
    setProgressInfo({ step: 'Enviando datos...', percent: 0 })
    startPolling()
  }, [startPolling])

  // Cleanup
  useEffect(() => {
    return () => stopPolling()
  }, [stopPolling])

  if (!authenticated) {
    return (
      <ConfigProvider theme={{
        algorithm: theme.defaultAlgorithm,
        token: { colorPrimary: '#1677ff', borderRadius: 8 }
      }}>
        <LoginPage onLogin={() => setAuthenticated(true)} />
      </ConfigProvider>
    )
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Spin size="large" />
      </div>
    )
  }

  const processingOverlay = processing ? (
    <div style={{ textAlign: 'center', padding: '40px 20px' }}>
      <Spin size="large" />
      <div style={{ marginTop: 16 }}>
        <Progress percent={progressInfo.percent} status="active"
          style={{ maxWidth: 400, margin: '0 auto' }} />
      </div>
      <p style={{ marginTop: 12, color: '#666', fontSize: 16 }}>
        {progressInfo.step || 'Procesando...'}
      </p>
    </div>
  ) : null

  const tabs = [
    {
      key: 'history',
      label: <span><HistoryOutlined /> Historial</span>,
      children: <HistoryTab onRestoreStarted={handleUploadStarted} />
    },
    {
      key: 'upload',
      label: <span><UploadOutlined /> Carga de datos</span>,
      children: <DataUploadTab onUploadStarted={handleUploadStarted} />
    },
    {
      key: 'migration',
      label: <span><SwapOutlined /> Migracion</span>,
      children: processing ? processingOverlay
        : <MigrationTab plans={plans} strategies={strategies} baseline={baseline} />
    },
    {
      key: 'graph',
      label: <span><ApartmentOutlined /> Grafo</span>,
      children: processing ? processingOverlay
        : <GraphTab plans={plans} baseline={baseline} paths={pathsEvaluated} components={components} />
    },
    {
      key: 'simulation',
      label: <span><ExperimentOutlined /> Simulacion por etapas</span>,
      children: processing ? processingOverlay
        : <StageSimulationTab plans={plans} baseline={baseline} components={components} />
    },
    {
      key: 'export',
      label: <span><ExportOutlined /> Exportar JSON</span>,
      children: processing ? processingOverlay
        : <ExportTab plans={plans} strategies={strategies} baseline={baseline} components={components} />
    },
  ]

  return (
    <ConfigProvider theme={{
      algorithm: theme.defaultAlgorithm,
      token: { colorPrimary: '#1677ff', borderRadius: 8 }
    }}>
      <Layout style={{ minHeight: '100vh', background: '#f0f2f5' }}>
        <Header style={{
          background: '#001529', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', padding: '0 24px'
        }}>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>
            Cloud Migration Planner
          </Title>
          <Button type="text" icon={<LogoutOutlined />}
            style={{ color: '#fff' }} onClick={handleLogout}>
            Salir
          </Button>
        </Header>
        <Content style={{ padding: '24px', maxWidth: 1400, margin: '0 auto', width: '100%' }}>
          {error && (
            <Alert type="error" message="Error" description={error}
              showIcon closable style={{ marginBottom: 16 }}
              onClose={() => setError(null)} />
          )}
          <Tabs items={tabs} size="large" defaultActiveKey="upload" />
        </Content>
      </Layout>
    </ConfigProvider>
  )
}

export default App
