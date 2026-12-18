"""Compare ranking alone using the same real embeddings and FAISS index."""
import statistics
import time
from functools import lru_cache

import psutil

from hta_core.config import load_settings
from hta_core.rag.embedder import OllamaEmbedder
from hta_core.rag.index_store import IndexStore
from hta_core.rag.retriever import Retriever

CASES = (
    ("Tell me about Mahabalipuram", "249"),
    ("Which Chola temples can I visit near Thanjavur?", "250"),
    ("Where is the Taj Mahal?", "252"),
    ("Who built the temple complex at Angkor?", "668"),
    ("தாஜ்மஹால் எந்த நாட்டில் உள்ளது?", "252"),
    ("एलोरा की गुफाएँ किस देश में हैं?", "243"),
)


def main():
    settings = load_settings()
    store = IndexStore.load(settings)
    embedder = OllamaEmbedder(settings)

    class Cached:
        @staticmethod
        @lru_cache(maxsize=16)
        def vector(q):
            return embedder.embed_query(q)

        def embed_query(self, q):
            return self.vector(q).copy()

    cached = Cached()
    for question, _ in CASES:
        cached.vector(question)
    process = psutil.Process()
    for enabled in (False, True):
        engine = Retriever(store, cached, settings.default_top_k, settings.max_chunks_per_property,
                           settings.lexical_name_boost, neural_rerank=enabled)
        times, hits, recall = [], 0, 0
        for question, expected in CASES:
            start = time.perf_counter()
            rows = engine.retrieve(question, top_k=5)
            times.append(round(1000 * (time.perf_counter() - start)))
            if enabled and engine.reranker_status != "active":
                raise RuntimeError("Cannot benchmark fallback as neural retrieval")
            ids = [r.unesco_id for r in rows]
            hits += ids[0] == expected
            recall += expected in ids
            print(engine.reranker_status, question, ids, times[-1], "ms", flush=True)
        print("Top1", hits, "Top5", recall, "of", len(CASES), "warm median ms",
              statistics.median(times[1:]), "RSS MiB", round(process.memory_info().rss / 2**20),
              "peak MiB", round(getattr(process.memory_info(), "peak_wset", 0) / 2**20), flush=True)


if __name__ == "__main__":
    main()
