import { useState } from 'react'
import { Card, Input, Button, Typography, Alert, Layout } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import { login, setToken } from '../utils/apiClient'

const { Title, Text } = Typography

function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async () => {
    if (!username || !password) {
      setError('Introduce usuario y contraseña')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await login(username, password)
      if (res.ok && res.token) {
        setToken(res.token)
        onLogin()
      } else {
        setError(res.message || 'Credenciales incorrectas')
      }
    } catch (err) {
      setError('Error de conexión con el servidor')
    } finally {
      setLoading(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleSubmit()
  }

  return (
    <Layout style={{ minHeight: '100vh', background: '#f0f2f5', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
      <Card style={{ width: 380, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <Title level={3} style={{ margin: 0 }}>Migration Planner</Title>
        </div>

        {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}

        <Input
          size="large"
          placeholder="Usuario"
          prefix={<UserOutlined />}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{ marginBottom: 12 }}
        />
        <Input.Password
          size="large"
          placeholder="Contraseña"
          prefix={<LockOutlined />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{ marginBottom: 20 }}
        />
        <Button type="primary" size="large" block loading={loading} onClick={handleSubmit}>
          Entrar
        </Button>
      </Card>
    </Layout>
  )
}

export default LoginPage
