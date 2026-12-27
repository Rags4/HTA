# HTA split deployment

Vercel imports only ui as a Vite project. Omit VITE_HTA_API_URL for catalogue mode.
The public frontend contains no API credentials.

## Runpod preparation

From the repository root build a Linux amd64 image with Docker BuildKit.
The image excludes the optional neural reranker and the large embeddings JSONL.
It reads the FAISS index and mapping, GeoJSON and OSM Parquet directly.

    docker build --platform linux/amd64 -f deploy/runpod/Dockerfile -t hta-api:local .

After approving hosting costs, publish to a private registry accessible by Runpod.
Use the image on a GPU Pod with persistent storage mounted at /workspace.
Keep the default command. Set HTA_CORS_ORIGINS to the Vercel production origin
including https and no trailing slash. Initial startup downloads bge-m3 and qwen3:8b.
Check GPU usage, /health, retrieval and streaming before connecting the frontend.

Keep Ollama private. The API has no user authentication. Use an authenticated,
rate-limited HTTPS gateway to port 8010 before public use. CORS alone cannot
prevent direct API calls. Set VITE_HTA_API_URL on Vercel to that gateway origin
and redeploy. Never place Runpod or registry credentials in VITE variables.
