"""Run with python -m tools.verify_voice from backend. Requires local embeddings and FAISS."""
from unittest.mock import Mock
import unittest

from ollama import Client

from hta_core.config import load_settings
from hta_core.rag.embedder import OllamaEmbedder
from hta_core.rag.service import RagService
from hta_core.rag.localized import country_site, country_reply
from hta_core.rag.types import RetrievedChunk


class VoiceAnswers(unittest.TestCase):
    def test_guardrails(self):
        q = "ताजमहल किस देश में है?"
        self.assertIsNone(country_site(q + " Why?", "hi"))
        self.assertIsNone(country_site(q, "en"))
        def row(uid, country):
            return RetrievedChunk(uid, "", 1, dict(name_en="Taj Mahal", source_record_id=uid,
                                                    country_or_state_as_listed=country))
        good = row("252", "India")
        for rows in ([], [row("1", "India")], [row("252", None)], [good, row("252", "Cambodia")]):
            self.assertIsNone(country_reply("Taj Mahal", "hi", rows))
        other = RetrievedChunk("2", "", 1, {})
        self.assertEqual(country_reply("Taj Mahal", "hi", [other, good])[0], "भारत [Source 2]")

    def test_local_index(self):
        model = Mock()
        settings = load_settings()
        client = Client(host=settings.ollama_host)
        self.addCleanup(client.close)
        service = RagService.from_settings(
            settings, embedder=OllamaEmbedder(settings, client), answerer=model)
        for lang, question, uid, expected in (
            ("ta", "தாஜ்மஹால் எந்த நாட்டில் உள்ளது?", "252", "இந்தியா"),
            ("hi", "ताजमहल किस देश में है?", "252", "भारत"),
            ("ta", "அங்கோர் எந்த நாட்டில் உள்ளது?", "668", "கம்போடியா"),
            ("hi", "अंगकोर किस देश में है?", "668", "कंबोडिया"),
            ("ta", "எல்லோரா குகைகள் எந்த நாட்டில் உள்ளன?", "243", "இந்தியா"),
            ("hi", "एलोरा की गुफाएँ किस देश में हैं?", "243", "भारत"),
        ):
            with self.subTest(question=question):
                result = service.query(question, language=lang, top_k=5)
                self.assertEqual(len(result.sources), 5)
                self.assertEqual(result.sources[0].unesco_id, uid)
                self.assertTrue(result.answer.grounded)
                self.assertEqual(result.answer.text, expected + " [Source 1]")
                events = list(service.stream_answer(question, language=lang, top_k=5))
                self.assertEqual("".join(e["data"]["text"] for e in events if e["event"] == "delta"),
                                 result.answer.text)
                self.assertTrue(events[-1]["data"]["grounded"])
                self.assertFalse(events[-1]["data"]["llm_called"])
        self.assertFalse(model.mock_calls)


if __name__ == "__main__":
    unittest.main()
