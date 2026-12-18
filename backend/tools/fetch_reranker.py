"""Download only the pinned public graph and vocabulary, then verify before use."""
from pathlib import Path
from urllib.request import urlretrieve

from hta_core.rag.cross_encoder import CACHE, FILES, REVISION, verify


def main():
    CACHE.mkdir(exist_ok=True)
    for name, digest in FILES.items():
        target = CACHE / Path(name).name
        if not target.exists():
            temp = target.with_suffix(".part")
            urlretrieve(f"https://huggingface.co/onnx-community/bge-reranker-v2-m3-ONNX/resolve/{REVISION}/{name}", temp)
            verify(temp, digest)
            temp.replace(target)
        verify(target, digest)
        print("Verified", target.name)


if __name__ == "__main__":
    main()
