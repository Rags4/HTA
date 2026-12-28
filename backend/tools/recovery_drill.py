"""Restore only the manifest assets into scratch space and verify the index."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from hta_core.assets import MANIFEST, INDEX, MAPPING, verify_file
from hta_core.config import load_settings
from hta_core.errors import ConfigurationError
from hta_core.rag.index_store import IndexStore


def drill():
    root = Path(__file__).resolve().parents[2]
    with TemporaryDirectory(prefix="hta-recovery-") as tmp:
        target = Path(tmp)
        archive = target / "assets.zip"
        with ZipFile(archive, "x") as z:
            for name in MANIFEST["files"]:
                verify_file(name, root / name)
                z.write(root / name, name)
        with ZipFile(archive) as z:
            for name in MANIFEST["files"]:
                z.extract(name, target)
                verify_file(name, target / name)
            cfg = load_settings({}).with_overrides(index_path=target / INDEX,
                mapping_path=target / MAPPING, rag_dir=(target / INDEX).parent)
            store = IndexStore.load(cfg)
            if store.size != 10330:
                raise RuntimeError("Unexpected vector count")
            print("Restored", len(z.namelist()), "assets and loaded", store.size, "vectors")
            (target / MAPPING).write_bytes(b"corrupt")
            try:
                verify_file(MAPPING, target / MAPPING)
            except ConfigurationError:
                z.extract(MAPPING, target)
                verify_file(MAPPING, target / MAPPING)
                print("Detected and recovered corrupt mapping")
            else:
                raise RuntimeError("Corruption missed")


if __name__ == "__main__":
    drill()
