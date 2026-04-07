# Cloud Migration Planner

An optimization tool for planning the staged migration of enterprise software components from on-premise infrastructure to cloud, minimizing latency violations across critical service paths.

Developed as part of the PAE (Engineering Application Project) at [ETSETB - UPC](https://etsetb.upc.edu/), in collaboration with an industry partner.

## Problem Statement

Given a distributed system with **473 software components** interconnected through **~55,000 service calls** and monitored via **259 critical paths**, the goal is to find an optimal staged migration plan that:

- Migrates all on-premise components to cloud
- Keeps latency below a threshold (default: **150 ms**) on every critical path after each migration step
- Minimizes the number of migration stages
- Accounts for a **+30 ms cross-architecture penalty** when a service call crosses the on-premise/cloud boundary

### Constraints

| Parameter | Description | Default |
|-----------|-------------|---------|
| `L_max` | Maximum allowed latency per critical path | 150 ms |
| `c_min` / `c_max` | Min/max components per migration step | 1 / 5 |
| `L_extra` | Latency penalty for cross-architecture calls | 30 ms |

## Algorithms

Six migration planning algorithms are implemented and compared:

| Algorithm | Strategy | Strengths |
|-----------|----------|-----------|
| **Greedy** | Migrate components that minimize violators at each step | Fast, simple baseline |
| **Beam Search** | Maintain K best partial solutions in parallel | Better exploration than greedy |
| **Impact-based** | Classify by presence in violating paths; migrate low-risk first | Intuitive risk management |
| **Cluster-based** | Group frequently communicating components; migrate together | Minimizes cross-architecture calls |
| **Simulated Annealing** | Probabilistic acceptance of worse solutions to escape local minima | Global optimization |
| **Genetic Algorithm** | Population-based evolution with crossover and mutation | Explores diverse solutions |

All algorithms use a **critical path method (DAG-based)** to compute end-to-end latency, with precomputed path structures for fast evaluation.

## Architecture

```
cloud-migration-planner/
├── algorithms/          # Migration planning algorithms (Python)
│   ├── common.py        # Shared: data loading, latency computation, evaluation
│   ├── algo_greedy.py
│   ├── algo_beam_search.py
│   ├── algo_impact.py
│   ├── algo_clusters.py
│   ├── algo_simulated_annealing.py
│   ├── algo_genetic.py
│   └── compare_all.py   # Run all algorithms and compare results
├── backend/             # REST API (FastAPI + Python)
│   ├── app.py           # Entry point with JWT auth middleware
│   ├── routes/          # API endpoints
│   └── services/        # Business logic and disk persistence
├── frontend/            # Web UI (React + Ant Design + Recharts)
│   └── app/
├── data/                # Anonymized dataset
│   ├── nodes.csv        # 210K method nodes with component mapping
│   ├── edges_with_time.csv  # 55K service calls with avg latency
│   └── paths.csv        # 259 critical paths
├── docker/              # Docker configuration files
├── Dockerfile           # Multi-stage build (frontend + backend)
├── docker-compose.yml   # Production deployment
└── docker-compose.dev.yml  # Development with hot reload
```

## Quick Start

### Run algorithms from CLI

```bash
pip install pandas numpy

# Run a single algorithm
cd algorithms
python algo_greedy.py

# Compare all algorithms
python compare_all.py
```

### Run the full-stack application

```bash
# With Docker Compose
docker compose up --build

# Access at http://localhost:3000
# Default credentials: admin / admin
```

### Development mode

```bash
# Backend
cd backend
pip install -r requirements.txt
uvicorn app:app --reload --port 8000

# Frontend (separate terminal)
cd frontend/app
npm install
npm run dev
```

## Dataset

The dataset is anonymized and contains:

- **nodes.csv** — 210,092 method-level nodes, each mapped to a component and architecture (`on-prem` / `cloud`)
- **edges_with_time.csv** — 55,361 service call edges with average latency in milliseconds
- **paths.csv** — 259 critical paths defined as ordered sequences of `(invoker, invoked)` tuples

## Web Application

The React frontend provides:

- **Data Upload** — Upload custom CSV datasets with configurable parameters
- **Migration Visualization** — Interactive charts comparing algorithm performance (violators over time, latency peaks)
- **Stage Simulation** — Step through migration plans and see the impact of each stage
- **Component Graph** — Force-directed graph of component dependencies with architecture coloring
- **Export** — Download migration plans as JSON

## Tech Stack

- **Backend**: Python 3.11, FastAPI, Pandas, NumPy
- **Frontend**: React 18, Ant Design 6, Recharts, Vite
- **Deployment**: Docker, Nginx, Supervisor
- **Authentication**: JWT with environment-based credentials

## Author

- **Irene Sarrias Pérez**

Telecommunications Engineering, ETSETB — Universitat Politècnica de Catalunya (UPC)

## License

Academic project — PAE ETSETB, UPC (2026)
