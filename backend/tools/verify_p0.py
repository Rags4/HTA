"""Offline checks for the default assistant policy. Run from backend with python -m tools.verify_p0."""
import unittest
from unittest.mock import Mock

from hta_core.config import load_settings
from hta_core.rag.grounding import WITHHELD_ANSWER_TEXT
from hta_core.rag.prompt import build_prompt
from hta_core.rag.service import RagService
from hta_core.rag.types import Answer, RetrievedChunk


class AssistantPolicy(unittest.TestCase):
    def setUp(self):
        self.chunk = RetrievedChunk("1", "Taj Mahal is in India.", 0.9, {"name_en": "Taj Mahal"})
        self.retriever = Mock()
        self.retriever.retrieve.return_value = [self.chunk]
        self.model = Mock()
        store = Mock(size=1, dimension=1024)
        store.unesco_ids.return_value = {"1"}
        self.service = RagService(load_settings({}), store, Mock(), self.retriever, self.model)

    def test_blocked(self):
        unsafe = "The site opened in 2099 [Source 1]."
        self.model.compose.return_value = Answer(unsafe)
        self.model.compose_stream.return_value = [unsafe[:10], unsafe[10:]]
        q = "When did the Taj Mahal open?"
        answer = self.service.query(q).answer
        self.assertTrue(answer.withheld)
        self.assertEqual(answer.text, WITHHELD_ANSWER_TEXT)
        events = list(self.service.stream_answer(q))
        self.assertEqual([e["data"]["text"] for e in events if e["event"] == "delta"],
                         [WITHHELD_ANSWER_TEXT])
        self.assertTrue(events[-1]["data"]["withheld"])
        self.assertEqual(events[-1]["data"]["chars"], len(WITHHELD_ANSWER_TEXT))

    def test_supported(self):
        text = "Taj Mahal is in India [Source 1]."
        self.model.compose_stream.return_value = [text[:5], text[5:]]
        events = list(self.service.stream_answer("Where is Taj Mahal?"))
        self.assertEqual(events[2]["data"]["text"], text)
        self.assertTrue(events[-1]["data"]["grounded"])

    def test_clarifications(self):
        for q in ("What is Bharatanatyam?", "What should I know before visiting a temple?"):
            reply = self.service.query(q)
            events = list(self.service.stream_answer(q))
            self.assertFalse(reply.meta["llm_called"])
            self.assertFalse(events[-1]["data"]["llm_called"])
            self.assertEqual(reply.answer.text, events[2]["data"]["text"])
            self.assertEqual(reply.answer.grounding["status"], "insufficient")
        self.assertFalse(self.model.mock_calls)

    def test_budget(self):
        chunk = RetrievedChunk("1", "Early history. " * 80 + "Architecture features marble.", 0.9, {})
        short = build_prompt("Explain architecture", [chunk])
        self.assertIn("Architecture features marble.", short)
        self.assertLess(len(short), len(build_prompt("Explain architecture", [chunk], detail="detailed")))

    def test_invalid_setting(self):
        self.assertTrue(load_settings({"HTA_GROUNDING_STRICT": "typo"}).grounding_strict)

    def test_multilingual_evidence(self):
        from hta_core.rag.grounding import validate_grounding
        for claim in ("தாஜ்மஹால் இந்தியாவில் உள்ளது", "ताजमहल भारत में है"):
            with self.subTest(claim=claim):
                text = claim + " [Source 1]"
                report = validate_grounding(text, [self.chunk], "")
                self.assertFalse(report.is_grounded)
                self.assertEqual(report.coverage, 0)
                translated = RetrievedChunk("1", claim, 0.9, {})
                self.assertTrue(validate_grounding(text, [translated], "").is_grounded)


if __name__ == "__main__":
    unittest.main()
