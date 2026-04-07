const BASE = '/api'

function getToken() {
  return localStorage.getItem('auth_token')
}

export function setToken(token) {
  localStorage.setItem('auth_token', token)
}

export function clearToken() {
  localStorage.removeItem('auth_token')
}

export function hasToken() {
  return !!localStorage.getItem('auth_token')
}

async function request(url, options = {}) {
  const token = getToken()
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  if (token) {
    headers['Authorization'] = 'Bearer ' + token
  }

  const res = await fetch(url, { ...options, headers })

  if (res.status === 401) {
    clearToken()
    window.dispatchEvent(new Event('auth:expired'))
    throw new Error('Sesión expirada')
  }
  if (!res.ok) {
    const text = await res.text()
    throw new Error('API error ' + res.status + ': ' + text)
  }
  return res.json()
}

export const login = (username, password) =>
  request(BASE + '/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })

export const fetchStatus = () =>
  request(BASE + '/migration/status')

export const fetchProgress = () =>
  request(BASE + '/migration/progress')

export const uploadData = (nodes, edges, paths, settings) =>
  request(BASE + '/migration/upload', {
    method: 'POST',
    body: JSON.stringify({ nodes, edges, paths, settings }),
  })

export const fetchAllResults = () =>
  request(BASE + '/migration/all')

export const fetchBaseline = () =>
  request(BASE + '/migration/baseline')

export const fetchAlgorithms = () =>
  request(BASE + '/migration/algorithms')

export const fetchPaths = function(umbral) {
  return request(BASE + '/paths/?umbral=' + (umbral || 150))
}

export const fetchComponents = () =>
  request(BASE + '/components/')

export const evaluateWithMigrated = (components) =>
  request(BASE + '/migration/evaluate', {
    method: 'POST',
    body: JSON.stringify(components),
  })

export const fetchPathLatency = (pathId, migrated) =>
  request(BASE + '/migration/path-latency/' + pathId, {
    method: 'POST',
    body: JSON.stringify(migrated || null),
  })

export const fetchGraphData = (migrated) =>
  request(BASE + '/migration/graph', {
    method: 'POST',
    body: JSON.stringify(migrated || null),
  })

export const fetchHistory = () =>
  request(BASE + '/history/')

export const restoreSnapshot = (snapshotId) =>
  request(BASE + '/history/restore/' + snapshotId, { method: 'POST' })

export const deleteSnapshot = (snapshotId) =>
  request(BASE + '/history/' + snapshotId, { method: 'DELETE' })
