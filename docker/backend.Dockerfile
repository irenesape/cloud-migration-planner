FROM python:3.11-slim

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Backend
COPY backend/ /app/

# Algorithms — backend imports from /algorithms/
# (migration_service.py does sys.path.insert with ../../algorithms from services/)
COPY algorithms/ /algorithms/

# Volume for persisting history and results
VOLUME ["/app/uploaded_data", "/app/results", "/app/csv_history"]

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
