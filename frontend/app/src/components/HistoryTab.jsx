import { useState, useEffect, useCallback } from 'react'
import { Typography, Table, Button, Space, Tag, Popconfirm, message, Empty, Card } from 'antd'
import { ReloadOutlined, DeleteOutlined, HistoryOutlined } from '@ant-design/icons'
import { fetchHistory, restoreSnapshot, deleteSnapshot } from '../utils/apiClient'

const { Title, Text } = Typography

function HistoryTab({ onRestoreStarted }) {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(false)
  const [restoring, setRestoring] = useState(null)

  const loadHistory = useCallback(async () => {
    setLoading(true)
    try {
      const data = await fetchHistory()
      setHistory(data)
    } catch {
      // backend might not have history yet
      setHistory([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadHistory() }, [loadHistory])

  const handleRestore = async (id) => {
    setRestoring(id)
    try {
      const res = await restoreSnapshot(id)
      if (res.ok) {
        message.success('Restauración iniciada, reprocesando datos...')
        onRestoreStarted?.()
      } else {
        message.error(res.message || 'No se pudo restaurar')
      }
    } catch (err) {
      message.error('Error: ' + err.message)
    } finally {
      setRestoring(null)
    }
  }

  const handleDelete = async (id) => {
    try {
      await deleteSnapshot(id)
      message.success('Snapshot eliminado')
      loadHistory()
    } catch (err) {
      message.error('Error: ' + err.message)
    }
  }

  const columns = [
    {
      title: 'Fecha', dataIndex: 'date', width: 200,
      render: (v) => new Date(v).toLocaleString('es-ES'),
      sorter: (a, b) => new Date(a.date) - new Date(b.date),
      defaultSortOrder: 'descend',
    },
    {
      title: 'Nodes', dataIndex: 'n_nodes', width: 100,
      render: (v) => <Tag>{v} filas</Tag>,
    },
    {
      title: 'Edges', dataIndex: 'n_edges', width: 100,
      render: (v) => <Tag>{v} filas</Tag>,
    },
    {
      title: 'Paths', dataIndex: 'n_paths', width: 100,
      render: (v) => <Tag>{v} filas</Tag>,
    },
    {
      title: 'Config limpieza', dataIndex: 'settings', width: 200,
      render: (s) => s ? (
        <Space size={[4, 4]} wrap>
          <Tag color="blue">null: {s.nullStrategy}</Tag>
          <Tag color="orange">high: {s.highTimeStrategy}</Tag>
        </Space>
      ) : '-',
    },
    {
      title: 'Acciones', width: 200,
      render: (_, record) => (
        <Space>
          <Button
            type="primary" size="small"
            icon={<ReloadOutlined />}
            loading={restoring === record.id}
            onClick={() => handleRestore(record.id)}
          >
            Restaurar
          </Button>
          <Popconfirm title="¿Eliminar este snapshot?" onConfirm={() => handleDelete(record.id)}>
            <Button danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <Title level={4}>Historial de datos subidos</Title>
      <Text type="secondary">
        Cada vez que subes CSVs se guarda una copia. Puedes restaurar cualquier versión anterior para reprocesarla.
      </Text>

      <Card style={{ marginTop: 16 }}>
        <div style={{ marginBottom: 16, textAlign: 'right' }}>
          <Button icon={<ReloadOutlined />} onClick={loadHistory} loading={loading}>
            Refrescar
          </Button>
        </div>

        {history.length === 0 && !loading ? (
          <Empty
            image={<HistoryOutlined style={{ fontSize: 48, color: '#bbb' }} />}
            description="Aún no hay datos en el historial. Sube archivos en la pestaña de carga."
          />
        ) : (
          <Table
            dataSource={history.map((h) => ({ ...h, key: h.id }))}
            columns={columns}
            pagination={{ pageSize: 10 }}
            size="small"
            loading={loading}
          />
        )}
      </Card>
    </div>
  )
}

export default HistoryTab
