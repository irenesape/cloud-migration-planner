import { useState } from 'react'
import {
  Card, Button, Upload, Select, InputNumber, Typography, Row, Col,
  Alert, Space, Descriptions, Tag
} from 'antd'
import {
  UploadOutlined, ThunderboltOutlined,
  SafetyOutlined, RocketOutlined
} from '@ant-design/icons'
import {
  readRowsFromFile, cleanNodesRows, cleanPathsRows, cleanEdgesRows,
  CLEANING_PRESETS, DEFAULT_SETTINGS
} from '../utils/dataProcessing'
import { uploadData } from '../utils/apiClient'

const { Title, Text } = Typography

function DataUploadTab({ onUploadStarted }) {
  const [rawFiles, setRawFiles] = useState({ nodes: null, paths: null, edges: null })
  const [settings, setSettings] = useState({ ...DEFAULT_SETTINGS })
  const [cleaningReport, setCleaningReport] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [error, setError] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [progress, setProgress] = useState('')

  const handleBeforeUpload = (type) => (file) => {
    setRawFiles((prev) => ({ ...prev, [type]: file }))
    return false
  }

  const applyPreset = (key) => setSettings({ ...CLEANING_PRESETS[key] })

  const processFiles = async () => {
    if (!rawFiles.nodes || !rawFiles.paths || !rawFiles.edges) {
      setError('Debes subir los tres archivos antes de procesar.')
      return
    }
    setIsProcessing(true)
    setError('')
    setWarnings([])
    setCleaningReport(null)
    setProgress('Leyendo y limpiando archivos...')

    try {
      const rawNodes = await readRowsFromFile(rawFiles.nodes, null)
      const rawPaths = await readRowsFromFile(rawFiles.paths, ';')
      const rawEdges = await readRowsFromFile(rawFiles.edges, ',')

      const nodesResult = cleanNodesRows(rawNodes, settings)
      const pathsResult = cleanPathsRows(rawPaths, settings)
      const edgesResult = cleanEdgesRows(rawEdges, settings)

      const newWarnings = []
      if (nodesResult.summary.invalidDropped > 0)
        newWarnings.push('Nodes: se descartaron ' + nodesResult.summary.invalidDropped + ' filas invalidas.')
      if (pathsResult.summary.emptyFullPathRows > 0)
        newWarnings.push('Paths: ' + pathsResult.summary.emptyFullPathRows + ' filas con full_path vacio.')
      if (edgesResult.summary.nullFound > 0)
        newWarnings.push('Edges: ' + edgesResult.summary.nullFound + ' avg_time nulos tratados.')
      if (edgesResult.summary.highDetected > 0)
        newWarnings.push('Edges: ' + edgesResult.summary.highDetected + ' avg_time altos tratados.')

      setWarnings(newWarnings)
      setCleaningReport({
        nodes: nodesResult.summary,
        paths: pathsResult.summary,
        edges: edgesResult.summary,
      })

      setProgress('Enviando datos al servidor...')
      await uploadData(nodesResult.data, edgesResult.data, pathsResult.data, settings)

      onUploadStarted()
      setProgress('')
    } catch (err) {
      setError(err.message || 'Error procesando los archivos.')
    } finally {
      setIsProcessing(false)
      setProgress('')
    }
  }

  const uploadProps = (type) => ({
    accept: '.csv,.xlsx,.xls',
    maxCount: 1,
    beforeUpload: handleBeforeUpload(type),
  })

  return (
    <div>
      <Title level={4}>Cargar y limpiar archivos fuente</Title>
      <Text type="secondary">
        Sube los tres archivos, configura la limpieza y procesa.
        Los datos se envian al servidor que ejecuta los algoritmos.
      </Text>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} md={8}>
          <Card title="1. Nodes" size="small">
            <Upload {...uploadProps('nodes')}>
              <Button icon={<UploadOutlined />}>Seleccionar nodes</Button>
            </Upload>
            {rawFiles.nodes && <Tag color="green" style={{ marginTop: 8 }}>{rawFiles.nodes.name}</Tag>}
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title="2. Paths" size="small">
            <Text type="secondary" style={{ fontSize: 12 }}>Se expande full_path</Text>
            <Upload {...uploadProps('paths')} style={{ marginTop: 8 }}>
              <Button icon={<UploadOutlined />}>Seleccionar paths</Button>
            </Upload>
            {rawFiles.paths && <Tag color="green" style={{ marginTop: 8 }}>{rawFiles.paths.name}</Tag>}
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title="3. Edges with time" size="small">
            <Text type="secondary" style={{ fontSize: 12 }}>Estrategia para null y outliers</Text>
            <Upload {...uploadProps('edges')} style={{ marginTop: 8 }}>
              <Button icon={<UploadOutlined />}>Seleccionar edges</Button>
            </Upload>
            {rawFiles.edges && <Tag color="green" style={{ marginTop: 8 }}>{rawFiles.edges.name}</Tag>}
          </Card>
        </Col>
      </Row>

      <Card title="Configuracion de limpieza" style={{ marginTop: 16 }}>
        <Space style={{ marginBottom: 16 }}>
          <Button icon={<ThunderboltOutlined />} onClick={() => applyPreset('rapido')}>Rapido</Button>
          <Button icon={<SafetyOutlined />} onClick={() => applyPreset('conservador')}>Conservador</Button>
          <Button icon={<RocketOutlined />} onClick={() => applyPreset('presentacion')}>Presentacion</Button>
        </Space>
        <Row gutter={[16, 16]}>
          <Col xs={24} md={8}>
            <Text strong>Null en avg_time</Text>
            <Select value={settings.nullStrategy}
              onChange={(v) => setSettings((p) => ({ ...p, nullStrategy: v }))}
              style={{ width: '100%', marginTop: 4 }}
              options={[
                { value: 'zero', label: 'Sustituir por 0' },
                { value: 'mean', label: 'Sustituir por media' },
                { value: 'median', label: 'Sustituir por mediana' },
                { value: 'keep_null', label: 'Mantener null' },
                { value: 'drop_row', label: 'Eliminar filas' },
              ]}
            />
          </Col>
          <Col xs={24} md={8}>
            <Text strong>avg_time altos</Text>
            <Select value={settings.highTimeStrategy}
              onChange={(v) => setSettings((p) => ({ ...p, highTimeStrategy: v }))}
              style={{ width: '100%', marginTop: 4 }}
              options={[
                { value: 'none', label: 'No tocar' },
                { value: 'cap', label: 'Limitar al umbral' },
                { value: 'drop_row', label: 'Eliminar filas' },
              ]}
            />
          </Col>
          <Col xs={24} md={8}>
            <Text strong>Umbral avg_time</Text>
            <InputNumber value={settings.highTimeThreshold} min={0}
              onChange={(v) => setSettings((p) => ({ ...p, highTimeThreshold: v || 0 }))}
              style={{ width: '100%', marginTop: 4 }}
            />
          </Col>
          <Col xs={24} md={8}>
            <Text strong>Valores -1 en paths</Text>
            <Select value={settings.negativeOneStrategy}
              onChange={(v) => setSettings((p) => ({ ...p, negativeOneStrategy: v }))}
              style={{ width: '100%', marginTop: 4 }}
              options={[
                { value: 'to_null', label: 'Convertir a null' },
                { value: 'keep', label: 'Mantener -1' },
                { value: 'drop', label: 'Eliminar filas' },
              ]}
            />
          </Col>
          <Col xs={24} md={8}>
            <Text strong>Filas invalidas</Text>
            <Select value={settings.invalidRowStrategy}
              onChange={(v) => setSettings((p) => ({ ...p, invalidRowStrategy: v }))}
              style={{ width: '100%', marginTop: 4 }}
              options={[
                { value: 'drop_warn', label: 'Descartar y avisar' },
                { value: 'stop_error', label: 'Parar con error' },
              ]}
            />
          </Col>
          <Col xs={24} md={8} style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Button type="primary" size="large" block loading={isProcessing} onClick={processFiles}>
              {progress || 'Procesar archivos'}
            </Button>
          </Col>
        </Row>
      </Card>

      {error && (
        <Alert type="error" message="Error" description={error} showIcon style={{ marginTop: 16 }} />
      )}
      {warnings.length > 0 && (
        <Alert type="warning" message="Advertencias de limpieza" showIcon style={{ marginTop: 16 }}
          description={
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          }
        />
      )}

      {cleaningReport && (
        <Card title="Resumen de limpieza" style={{ marginTop: 16 }}>
          <Row gutter={[16, 16]}>
            <Col xs={24} md={8}>
              <Card type="inner" title="Nodes" size="small">
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Filas originales">{cleaningReport.nodes.originalRows}</Descriptions.Item>
                  <Descriptions.Item label="Filas finales">{cleaningReport.nodes.finalRows}</Descriptions.Item>
                  <Descriptions.Item label="Invalidas descartadas">{cleaningReport.nodes.invalidDropped}</Descriptions.Item>
                </Descriptions>
              </Card>
            </Col>
            <Col xs={24} md={8}>
              <Card type="inner" title="Paths" size="small">
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Filas originales">{cleaningReport.paths.originalRows}</Descriptions.Item>
                  <Descriptions.Item label="Pares expandidos">{cleaningReport.paths.expandedPairs}</Descriptions.Item>
                  <Descriptions.Item label="Filas finales">{cleaningReport.paths.finalRows}</Descriptions.Item>
                </Descriptions>
              </Card>
            </Col>
            <Col xs={24} md={8}>
              <Card type="inner" title="Edges" size="small">
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Filas originales">{cleaningReport.edges.originalRows}</Descriptions.Item>
                  <Descriptions.Item label="Filas finales">{cleaningReport.edges.finalRows}</Descriptions.Item>
                  <Descriptions.Item label="Null encontrados">{cleaningReport.edges.nullFound}</Descriptions.Item>
                </Descriptions>
              </Card>
            </Col>
          </Row>
        </Card>
      )}
    </div>
  )
}

export default DataUploadTab
