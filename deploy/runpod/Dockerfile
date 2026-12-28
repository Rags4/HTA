FROM ollama/ollama@sha256:668c3d617fb5909328accbb74eb435e2fde5573a6b8227636c6d90fa0abf52b5 AS ollama
FROM python:3.11-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=ollama /usr/bin/ollama /usr/bin/ollama
COPY --from=ollama /usr/lib/ollama /usr/lib/ollama
WORKDIR /opt/hta/backend
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/assets.json .
COPY backend/hta_core hta_core
COPY backend/hta_api hta_api
COPY data/raw/whc001.geojson ../data/raw/
COPY data/processed/osm/pois.* ../data/processed/osm/
COPY data/processed/whc001_rag_documents/whc001_faiss* ../data/processed/whc001_rag_documents/
COPY deploy/runpod/start.py .
ENV OLLAMA_HOST=http://127.0.0.1:11434 OLLAMA_MODELS=/workspace/ollama HTA_API_HOST=0.0.0.0 HTA_API_PORT=8010 HTA_GROUNDING_STRICT=true HTA_EMBED_MODEL=bge-m3 NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility
EXPOSE 8010
CMD ["python","-u","start.py"]
