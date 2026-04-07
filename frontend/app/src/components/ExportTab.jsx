import { useState, useMemo } from 'react'
import { Typography, Select, Button, Card, Row, Col, Statistic, Space, message } from 'antd'
import { DownloadOutlined, CopyOutlined } from '@ant-design/icons'

const { Title, Text, Paragraph } = Typography

const LABELS = {
  greedy: 'Greedy',
  beam_search: 'Beam Search',
  impact: 'Por Impacto',
}

function ExportTab({ plans, strategies, baseline, components }) {
  const [selectedStrategy, setSelectedStrategy] = useState('greedy')

  const availableStrategies = useMemo(() => {
    if (!plans) return []
    return Object.keys(plans)
  }, [plans])

  const exportData = useMemo(() => {
    if (!plans || !plans[selectedStrategy]) return null

    const plan = plans[selectedStrategy]
    const stats = strategies?.estrategias?.[selectedStrategy]

    return {
      metadata: {
        algoritmo: selectedStrategy,
        algoritmo_label: LABELS[selectedStrategy] || selectedStrategy,
        fecha_exportacion: new Date().toISOString(),
        umbral_sla_ms: 150,
        penalizacion_cruce_ms: 30,
      },
      baseline: {
        total_paths: baseline?.total || 259,
        paths_violan_sla: baseline?.violan || 0,
        pct_cumplen_sla: baseline?.pct_cumplen || 0,
      },
      resumen: stats ? {
        total_pasos: stats.n_pasos,
        violadores_final: stats.violadores_final,
        pico_violadores_durante: stats.max_violadores_durante,
        pico_latencia_max_ms: stats.pico_latencia_max || 0,
        tiempo_calculo_s: stats.tiempo_calculo_s,
      } : null,
      plan_migracion: plan.map((p) => ({
        paso: p.paso,
        componentes: p.componentes || [],
        n_componentes: p.componentes?.length || 0,
        paths_fuera_sla: p.fuera_sla,
        latencia_max_ms: p.latencia_max || 0,
        pct_cumplen_sla: p.pct_cumplen,
      })),
    }
  }, [plans, strategies, baseline, selectedStrategy])

  const jsonString = useMemo(() => {
    if (!exportData) return ''
    return JSON.stringify(exportData, null, 2)
  }, [exportData])

  const handleDownload = () => {
    if (!jsonString) return
    const blob = new Blob([jsonString], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `plan_migracion_${selectedStrategy}_${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    message.success('JSON descargado')
  }

  const handleCopy = async () => {
    if (!jsonString) return
    await navigator.clipboard.writeText(jsonString)
    message.success('Copiado al portapapeles')
  }

  if (!plans) {
    return <p>Sube y procesa los archivos en la pestaña «Carga de datos» para poder exportar.</p>
  }

  return (
    <div>
      <Title level={4}>Exportar Plan de Migración</Title>
      <Text type="secondary">
        Genera y descarga un JSON con el plan de migración completo para integración con otros sistemas.
      </Text>

      <Card style={{ marginTop: 16, marginBottom: 16 }}>
        <Row gutter={16} align="middle">
          <Col xs={24} md={8}>
            <Text strong>Algoritmo a exportar:</Text>
            <Select
              value={selectedStrategy}
              onChange={setSelectedStrategy}
              style={{ width: '100%', marginTop: 4 }}
              options={availableStrategies.map((s) => ({ value: s, label: LABELS[s] || s }))}
            />
          </Col>
          <Col xs={24} md={16}>
            {exportData?.resumen && (
              <Row gutter={16}>
                <Col span={6}>
                  <Statistic title="Pasos" value={exportData.resumen.total_pasos} />
                </Col>
                <Col span={6}>
                  <Statistic title="Fuera SLA final" value={exportData.resumen.violadores_final}
                    valueStyle={{ color: '#3f8600' }} />
                </Col>
                <Col span={6}>
                  <Statistic title="Pico fuera SLA" value={exportData.resumen.pico_violadores_durante}
                    valueStyle={{ color: '#cf1322' }} />
                </Col>
                <Col span={6}>
                  <Statistic title="Tiempo" value={exportData.resumen.tiempo_calculo_s} suffix="s" precision={1} />
                </Col>
              </Row>
            )}
          </Col>
        </Row>

        <Space style={{ marginTop: 16 }}>
          <Button type="primary" icon={<DownloadOutlined />} size="large" onClick={handleDownload}>
            Descargar JSON
          </Button>
          <Button icon={<CopyOutlined />} size="large" onClick={handleCopy}>
            Copiar al portapapeles
          </Button>
        </Space>
      </Card>

      <Card title="Vista previa del JSON" size="small">
        <pre style={{
          background: '#f5f5f5', padding: 16, borderRadius: 8,
          maxHeight: 500, overflow: 'auto', fontSize: 12,
        }}>
          {jsonString}
        </pre>
      </Card>
    </div>
  )
}

export default ExportTab
