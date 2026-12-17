# Heritage Tourism Assistant

HTA combines a React map and travel interface with a FastAPI heritage assistant. The backend retrieves UNESCO WHC001 passages with BGE-M3 and FAISS, and generates cited answers through Ollama and Qwen3. Nearby services use a regional OpenStreetMap snapshot.

## Local setup

Install Git LFS before cloning, Python 3.11, Node.js with pnpm, and Ollama. Run these commands from the repository root in an activated Python environment with Ollama running.

~~~sh
git lfs pull
python -m pip install -r backend/requirements.txt
ollama pull bge-m3
ollama pull qwen3:8b
cd backend
python -m hta_api
~~~

In a second terminal, from the repository root, copy ui/.env.example to ui/.env.local and run the following commands.

~~~sh
cd ui
pnpm install --frozen-lockfile
pnpm dev
~~~

Open [HTA](http://127.0.0.1:5183) and check [API health](http://127.0.0.1:8010/health). Expect an ok status and 10,330 vectors. The default backend paths resolve from this checkout.

## Data and recovery

The repository includes the UNESCO [WHC001 catalogue](https://data.unesco.org/explore/assets/whc001/view/), FAISS index, passage mapping, embedding export and regional POI store. The JSONL embedding export uses Git LFS and is needed for rebuilding the index. Normal retrieval uses the index and mapping.

Nearby places are based on [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. The node extract covers Tamil Nadu, Puducherry and parts of neighbouring states. It excludes ways and relations.

The original India PBF and model binaries are external. Full archival verification, backup and restore in [the recovery guide](backend/ASSETS.md) require the original PBF matching the [manifest](backend/assets.json). Routine startup does not require it. To test the included runtime assets with Ollama running, use the following command from the project root.

~~~sh
python backend/tools/verify_assets.py .
~~~

See [API documentation](backend/README.md), [evaluation instructions](backend/evaluation/README.md) and [frontend documentation](ui/README.md).
