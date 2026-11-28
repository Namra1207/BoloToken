FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY requirements.txt .
# emergentintegrations is published on Emergent's package index
RUN pip install --extra-index-url https://d33sy5i8bnduwe.cloudfront.net/simple/ -r requirements.txt

COPY . .

EXPOSE 8001
# Seed demo data (idempotent), then serve the API
CMD ["sh", "-c", "python seed.py && uvicorn server:app --host 0.0.0.0 --port 8001 --workers 1"]
