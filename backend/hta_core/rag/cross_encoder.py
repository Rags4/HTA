"""Optional local BGE cross-encoder. No network calls during retrieval."""
from hashlib import file_digest
import logging
from pathlib import Path
from threading import Lock

import numpy as np

from .types import RetrievedChunk

CACHE = Path(__file__).resolve().parents[2] / ".reranker"
REVISION = "6f5ff65298512715a1e669753bc754d2bc8f367b"
FILES = {
    "onnx/model_int8.onnx": "912fc1215c2dbff6499700534bd8d31253af01573861abbfc43afd1fab6cce5d",
    "tokenizer.json": "8bf8afbfd11306bd872018c53bfdf2e160a56f8edbcf49933324404791c148d3",
}


def verify(path: Path, digest: str):
    with path.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Checksum mismatch for {path.name}")


class CrossEncoder:
    """Bound CPU and memory use by scoring one pair at a time, serially."""
    def __init__(self):
        self.lock = Lock()
        self.status = "pending"
        self.session = None

    def _load(self):
        import onnxruntime as ort
        from tokenizers import Tokenizer, Truncation

        for name, digest in FILES.items():
            verify(CACHE / Path(name).name, digest)
        tokenizer = Tokenizer.from_file(str(CACHE / "tokenizer.json"))
        tokenizer.truncation = Truncation(max_length=256)
        self.tokenizer = tokenizer.compile()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.enable_cpu_mem_arena = False
        options.add_session_config_entry("session.disable_prepacking", "1")
        self.session = ort.InferenceSession(str(CACHE / "model_int8.onnx"), options,
                                            providers=["CPUExecutionProvider"])

    def _score(self, question: str, row: RetrievedChunk) -> float:
        passage = f"{row.site_name or ''} | {row.country or ''} | {row.category or ''}\n{row.text}"
        encoded = self.tokenizer.encode((question, passage))
        inputs = {"input_ids": encoded.ids, "attention_mask": encoded.attention_mask,
                  "token_type_ids": encoded.type_ids}
        feed = {i.name: np.asarray([inputs[i.name]], dtype=np.int64)
                for i in self.session.get_inputs()}
        score = float(self.session.run(None, feed)[0].item())
        if not np.isfinite(score):
            raise ValueError("Non-finite reranking score")
        return score

    def rank(self, question: str, rows: list[RetrievedChunk]) -> list[RetrievedChunk]:
        if len(rows) < 2:
            return rows
        with self.lock:
            if self.status == "fallback":
                return rows
            try:
                if self.session is None:
                    self._load()
                ranked = sorted(rows, key=lambda r: self._score(question, r), reverse=True)
                self.status = "active"
                return ranked
            except Exception:
                logging.getLogger(__name__).exception("BGE unavailable, using catalogue ranking until restart")
                self.status = "fallback"
                self.session = None
                return rows
