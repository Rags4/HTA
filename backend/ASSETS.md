# HTA dataset recovery | 16 December 2026

Run from the repository root using Python 3.11 and the backend requirements. The trusted [manifest](assets.json) records the seven files, sizes, SHA-256 digests, upstream references, library versions and local Ollama model digests observed on the snapshot date. Original upstream release dates and the historical model binary used to embed the corpus are unconfirmed.

| Dataset | Runtime inputs | Recovery inputs |
|---|---|---|
| UNESCO WHC001 | GeoJSON, FAISS IndexFlatIP and ordered JSON mapping | BGE-M3 JSONL export, 10,330 passages, 1,024 dimensions, 1,273 property IDs |
| OpenStreetMap contributors, ODbL | Parquet and pois.meta.json | Geofabrik India PBF, regional node extract, 111,220 nodes including 89,156 named. Metadata was reconstructed on 12 December. |

## Verify and back up

~~~powershell
python backend/tools/assets.py verify
python backend/tools/assets.py backup --destination asset-backups/hta-2026-12-16-copy
~~~

Each copy requires about 2 GB free. Backup and restore use identical verified copying into a new directory. Existing destinations are refused. Only the seven listed files are copied. Keep the backup on a separate device with the matching Git revision. The local asset-backups directory is ignored by Git and shares the project's disk. Model binaries and the Python environment are separate.

## Restore to a fresh directory

On another machine check out the matching revision, install backend requirements, provision BGE-M3 and Qwen3 8B in Ollama, and compare the installed digests with the manifest. Moving model tags can change. The startup check validates embedding configuration and data hashes, not model binary identity.

~~~powershell
(Invoke-RestMethod http://127.0.0.1:11434/api/tags).models | Select-Object name,digest
python backend/tools/assets.py restore --source asset-backups/hta-2026-12-16 --destination temp/recovered-hta
python -X utf8 backend/tools/verify_assets.py temp/recovered-hta
~~~

The smoke test uses a real retrieval query and simulates missing and damaged files in isolation. An intentional 503 and startup log for the damaged POI fixture are expected. Require exit code zero. To switch the API to this restored tree, use a new terminal from the project root after stopping the previous instance.

~~~powershell
$root = (Resolve-Path temp/recovered-hta).Path
$env:HTA_FAISS_INDEX = "$root/data/processed/whc001_rag_documents/whc001_faiss.index"
$env:HTA_FAISS_MAPPING = "$root/data/processed/whc001_rag_documents/whc001_faiss_mapping.json"
$env:HTA_SITES_GEOJSON = "$root/data/raw/whc001.geojson"
$env:HTA_OSM_POIS = "$root/data/processed/osm/pois.parquet"
Set-Location backend
python -m hta_api
~~~

For permanent deployment choose a durable restore directory instead of temp. To roll back, restart from the original terminal with the previous dataset paths and matching code revision. The normal API checks the frozen pair before FAISS loads. Optional catalogue and POI failures disable their respective endpoints. Test-injected services bypass startup hashing. Full source inputs are only needed for the offline audit and backup.

## Rebuild and refresh

~~~powershell
python backend/tools/assets.py rebuild-rag --source asset-backups/hta-2026-12-16 --destination temp/rebuilt-rag
python backend/tools/ingest_osm_pois.py --input asset-backups/hta-2026-12-16/data/raw/osm/india-latest.osm.pbf --output temp/rebuilt-osm/pois.parquet
python backend/tools/verify_pois.py --path temp/rebuilt-osm/pois.parquet
~~~

The first command rebuilds only the pair from the frozen export and requires exact hashes. If floating-point normalization differs across machines, restore the archived pair. The OSM commands are for producing a candidate release. Ingestion additionally uses osmium 4.4.0 and pyarrow 26.0.1 on the review machine. Rebuilt metadata includes a new timestamp. The upstream latest URL can also change. Use the archived files for exact recovery.

New releases require independent provenance review, counts, coverage, retrieval checks, and a reviewed manifest update before deployment. Update the frozen shape and model checks when changing the corpus or embedding model. Never replace the trusted hashes merely to silence a failed audit.
