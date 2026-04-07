# ---- Stage 1: Build frontend ----
FROM node:20-alpine AS frontend-build
WORKDIR /app
COPY frontend/app/package.json frontend/app/package-lock.json ./
RUN npm ci
COPY frontend/app/ .
RUN npm run build

# ---- Stage 2: Final image (Python + nginx + frontend) ----
FROM python:3.11-slim

# Install nginx and supervisor
RUN apt-get update && apt-get install -y --no-install-recommends nginx supervisor \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Backend code
COPY backend/ /app/

# Algorithms
COPY algorithms/ /algorithms/

# Frontend static files
COPY --from=frontend-build /app/dist /usr/share/nginx/html

# Nginx config
COPY docker/nginx.apprunner.conf /etc/nginx/sites-enabled/default

# Supervisor config (runs nginx + uvicorn)
COPY docker/supervisord.conf /etc/supervisor/conf.d/supervisord.conf

EXPOSE 8080

CMD ["supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
