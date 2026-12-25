# Build React; only the deployed copy uses same-origin API URLs.
FROM node:22-bookworm-slim AS frontend-build
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN node -e "const fs=require('fs'); const p='src/App.jsx'; const s=fs.readFileSync(p,'utf8'); const t=s.replace(/https?:\/\/(?:127\.0\.0\.1|localhost):8000(?=\/)/g,''); if(t===s) throw Error('Expected local API URLs in App.jsx were not found'); fs.writeFileSync(p,t)"
RUN npm run build

# Serve the React build and the existing Python API on one public origin.
FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt numpy scikit-learn requests
COPY backend/*.py backend/*.csv backend/*.json ./
COPY --from=frontend-build /frontend/dist /app/frontend/dist
EXPOSE 10000
CMD ["sh", "-c", "exec python -m uvicorn deploy:app --host 0.0.0.0 --port ${PORT:-10000}"]
