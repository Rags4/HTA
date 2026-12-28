"""Multilingual regression suite using local embeddings and the UNESCO index."""
from dataclasses import replace
import unittest
from unittest.mock import Mock

from hta_core.rag.localized import grounding_claim, localized_reply, resolve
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
            ("242", "அஜந்தா குகைகளின் வரலாற்றைக் கூறுங்கள்", "अजंता की गुफाओं", "குப்தர்", "गुप्त"),
            ("251", "ஆக்ரா கோட்டையின் வரலாறு என்ன?", "आगरा के किले", "16", "16"),
            ("233", "குதுப் மினாரின் வரலாறு", "कुतुब मीनार", "72.5", "72.5"),
            ("274", "மச்சு பிச்சுவின் வரலாறு என்ன?", "माचू पिचू", "இன்கா", "इंका"),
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

    def test_new_history_streams(self):
        for uid, ta, hi in (
            ("231", "செங்கோட்டை", "लाल किला"),
            ("232", "ஹுமாயூனின் கல்லறை", "हुमायूँ के मकबरे"),
            ("524", "சாஞ்சி", "सांची"),
            ("244", "எலிபெண்டா குகைகள்", "एलिफेंटा की गुफाएँ"),
            ("255", "பதேபூர் சிக்ரி", "फतेहपुर सीकरी"),
            ("404", "ஏதென்ஸ் அக்ரோபொலிஸ்", "एथेंस का एक्रोपोलिस"),
            ("438", "சீனப் பெருஞ்சுவர்", "चीन की महान दीवार"),
            ("326", "பெட்ரா", "पेट्रा"),
            ("83", "வெர்சாய் அரண்மனை", "वर्साय का महल"),
            ("445", "பிரேசிலியா", "ब्रासीलिया"),
        ):
            for lang, q in (("ta", ta + " பற்றிக் கூறுங்கள்"), ("hi", hi + " का इतिहास बताइए")):
                with self.subTest(q=q):
                    reply = self.check_modes(q, lang)
                    self.assertEqual(reply.sources[0].unesco_id, uid)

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

    def test_citation_scope(self):
        name = "Taj Mahal"
        row = self.service.retrieve(name)[0]
        other = self.service.retrieve("Angkor")[0]
        for lang, label in (("ta", "இந்தியா"), ("hi", "भारत")):
            def check(text):
                return grounding_claim(name, "country", lang, [other, row], text)
            self.assertEqual(check(label + " [Source 2]"), "Taj Mahal is in India. [Source 2]")
            self.assertTrue(check(label + " Taj Mahal: India [Source 2]"))
            for invalid in ("पेरू [Source 2]", label, label + " [Source 1]",
                            label + " Angkor: Cambodia [Source 2]",
                            label + " [Source 2] 1800", label + " [Source 2] [Source 1]"):
                self.assertEqual(check(invalid), "")
        key = "Tell me about Taj Mahal"
        history = self.service.retrieve(key)[0]
        for lang in ("ta", "hi"):
            text, evidence = localized_reply(key, "history", lang, [other, history])
            self.assertTrue(text.endswith("[Source 2]"))
            self.assertTrue(evidence.endswith("[Source 2]"))
            changed = replace(history, text=history.text.replace("1631", "1800"))
            self.assertIsNone(localized_reply(key, "history", lang, [changed]))

    def test_strict_stream_blocks_false_translation(self):
        from unittest.mock import patch
        from hta_core.rag.types import Answer
        settings = self.service.settings.with_overrides(grounding_strict=True)
        service = RagService.from_settings(settings, store=self.service.store, answerer=self.model)
        with patch("hta_core.rag.service.localized_reply", return_value=None):
            for lang, question, bad, refusal in (
                ("ta", "அங்கோர் எந்த நாட்டில் உள்ளது?", "சிங்கப்பூர் [Source 1]", "ஆதார"),
                ("hi", "अंगकोर किस देश में है?", "भारत [Source 1]", "पुष्टि"),
            ):
                self.model.compose.return_value = Answer(answer=bad, language=lang, model="fixture")
                self.model.compose_stream.return_value = [bad]
                result = service.query(question, language=lang, top_k=1)
                self.assertTrue(result.answer.withheld)
                self.assertIn("localized_claim_mismatch", result.answer.grounding["flags"])
                events = list(service.stream_answer(question, language=lang, top_k=1))
                text = "".join(e["data"]["text"] for e in events if e["event"] == "delta")
                self.assertIn(refusal, text)
                self.assertEqual(text, result.answer.text)
                self.assertNotIn(bad, text)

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
