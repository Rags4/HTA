"""Offline tests for shared retrieval and history prompts."""
import unittest
from unittest.mock import Mock, patch

from hta_core.rag.cross_encoder import CrossEncoder
from hta_core.config import load_settings

import numpy as np

from hta_core.rag.prompt import build_prompt
from hta_core.rag.retriever import Retriever


class RerankTests(unittest.TestCase):
    def setUp(self):
        self.rows = []
        for i in range(26):
            self.add(str(i), "Other site", "Other text")
        self.add("249", "Group of Monuments at Mahabalipuram", "Founded by the Pallavas.")
        self.add("249", "Group of Monuments at Mahabalipuram",
                 "Short Description: Rock temples.\n\nDescription: Rock temples.")
        self.add("5a", "Forest A", "Trees", "Natural")
        self.add("5b", "Forest B", "River", "Natural")
        store = Mock(size=len(self.rows), dimension=1)
        store.row.side_effect = self.rows.__getitem__
        store.search.side_effect = lambda _, k: ([np.linspace(1, 0, k)], [range(k)])
        embedder = Mock()
        embedder.embed_query.return_value = np.ones((1, 1))
        self.engine = Retriever(store, embedder, neural_rerank=True)
        self.search = Retriever(store, embedder).retrieve

    def add(self, uid, name, text, category="Cultural"):
        self.rows.append(dict(chunk_id=str(len(self.rows)), text=text, metadata=dict(
            source_record_id=uid, name_en=name, category=category)))

    def test_history(self):
        for q in ("Tell me about Mahabalipuram", "What is the history of Mahabalipuram?"):
            rows = self.search(q)
            self.assertEqual([r.unesco_id for r in rows], ["249", "249"])
            self.assertLess(rows[0].score, rows[1].score)
            self.assertIn("Short Description", rows[0].text)
            self.assertEqual(build_prompt(q, rows).count("Rock temples."), 1)
            self.assertEqual(self.search(q, top_k=1), rows[:1])

    def test_neural_shortlist(self):
        self.assertFalse(load_settings({}).neural_rerank)
        self.assertTrue(load_settings({"HTA_NEURAL_RERANK": "true"}).neural_rerank)
        with patch.object(CrossEncoder, "rank", side_effect=lambda q, rows: rows[::-1]):
            rows = self.engine.retrieve("examples", top_k=5)
            self.assertEqual([r.chunk_id for r in rows], ["5", "4", "3", "2", "1"])
            history = self.engine.retrieve("Tell me about Mahabalipuram")
            self.assertIn("Short Description", history[0].text)
            self.assertTrue(all(r.category == "Natural" for r in
                                self.engine.retrieve("Which sites are natural heritage?")))

    def test_fallback(self):
        with patch.object(CrossEncoder, "_load", side_effect=ImportError) as load:
            with self.assertLogs("hta_core.rag.cross_encoder", level="ERROR"):
                for _ in range(2):
                    self.assertEqual(self.engine.retrieve("examples"), self.search("examples"))
            load.assert_called_once()
            self.assertEqual(self.engine.reranker_status, "fallback")

    def test_category(self):
        rows = self.search("Which sites are natural heritage?")
        self.assertEqual([r.category for r in rows], ["Natural", "Natural"])

    def test_no_single_site_filter(self):
        for q in ("Tell me about the distance from Mahabalipuram to Angkor",
                  "Tell me about Other site", "Tell me about the temple"):
            self.assertEqual(len(self.search(q)), 5)


if __name__ == "__main__":
    unittest.main()
