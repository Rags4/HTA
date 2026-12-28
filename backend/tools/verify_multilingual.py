"""Multilingual regression suite using local embeddings and the UNESCO index."""
from dataclasses import replace
import unittest
from unittest.mock import Mock

from hta_core.rag.localized import localized_reply, resolve
from ollama import Client

from hta_core.config import load_settings
from hta_core.rag.embedder import OllamaEmbedder
from hta_core.rag.service import RagService


class Multilingual(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = Mock()
        settings = load_settings()
        client = Client(host=settings.ollama_host)
        cls.addClassCleanup(client.close)
        cls.service = RagService.from_settings(
            settings, embedder=OllamaEmbedder(settings, client), answerer=cls.model)

    def check_modes(self, q, lang):
        retrieval = self.service.query(q, mode="retrieval", language=lang)
        reply = self.service.query(q, language=lang)
        self.assertIsNone(retrieval.answer)
        self.assertEqual(retrieval.sources, reply.sources)
        self.assertEqual(reply.question, q)
        self.assertTrue(reply.answer.grounded)
        self.assertFalse(reply.meta["llm_called"])
        self.assertIn("[Source 1]", reply.answer.text)
        events = list(self.service.stream_answer(q, language=lang))
        self.assertEqual("".join(e["data"]["text"] for e in events if e["event"] == "delta"),
                         reply.answer.text)
        self.assertTrue(events[-1]["data"]["grounded"])
        return reply

    def test_history(self):
        for uid, ta, hi, term_ta, term_hi in (
            ("249", "மகாபலிபுரத்தின் வரலாறு என்ன?", "महाबलीपुरम", "பல்லவ", "पल्लव"),
            ("250", "சோழர் கோயில்கள் பற்றி சொல்லுங்கள்", "चोल मंदिर", "சோழ", "चोल"),
            ("241", "ஹம்பியின் வரலாறு", "हम्पी", "விஜயநகர", "विजयनगर"),
            ("252", "தாஜ்மஹாலின் வரலாறு என்ன", "ताजमहल", "1631", "1631"),
            ("243", "எல்லோரா குகைகள் பற்றி சொல்லுங்க", "एलोरा की गुफाएँ", "600", "600"),
            ("668", "அங்கோர் பற்றி கூறுங்கள்", "अंगकोर", "கெமர்", "खमेर"),
        ):
            for lang, q, term in (("ta", ta, term_ta), ("hi", hi + " के बारे में बताइए।", term_hi)):
                with self.subTest(q=q):
                    result = self.check_modes(q, lang)
                    self.assertEqual({r.unesco_id for r in result.sources}, {uid})
                    self.assertIn(term, result.answer.text)

    def test_peru(self):
        for lang, question, country in (
            ("hi", "माचू पिचू किस देश में है?", "पेरू"),
            ("ta", "மச்சு பிச்சு எந்த நாட்டில் உள்ளது?", "பெரு"),
        ):
            reply = self.check_modes(question, lang)
            self.assertEqual(reply.sources[0].unesco_id, "274")
            self.assertIn(country, reply.answer.text)

    def test_lists(self):
        for category, ta, hi in (("Natural", "இயற்கை", "प्राकृतिक"),
                                 ("Mixed", "கலப்பு", "मिश्रित"),
                                 ("Cultural", "கலாச்சார", "सांस्कृतिक")):
            for lang, q in (("ta", ta + " பாரம்பரிய தளங்கள் எவை?"), ("hi", hi + " धरोहर स्थल बताइए")):
                with self.subTest(q=q):
                    result = self.check_modes(q, lang)
                    self.assertEqual({r.category for r in result.sources}, {category})
                    self.assertIn(ta if lang == "ta" else hi, result.answer.text)

    def test_guards(self):
        key, intent = resolve("Can you tell me about Mamallapuram?", "en")
        row = self.service.retrieve(key)[0]
        self.assertEqual(row.unesco_id, "249")
        self.assertIsNone(localized_reply(key, intent, "ta", [replace(row, text="Description: changed")]))
        self.assertIsNone(localized_reply(key, intent, "hi", [replace(row, metadata={})]))
        for q in ("Tell me about travel from Hampi to Ellora", "ताजमहल और हम्पी के बारे में बताइए"):
            self.assertEqual(resolve(q, "hi"), (q, ""))


if __name__ == "__main__":
    unittest.main()
