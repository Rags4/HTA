"""Local Qwen history diagnostic. Disable catalogue shortcuts only in this test."""
import json
from pathlib import Path
from unittest.mock import patch

from hta_core.config import load_settings
from hta_core.rag.service import RagService

QUESTIONS = [
    ("252", "தாஜ்மஹாலின் வரலாறு என்ன?", "ताजमहल का इतिहास क्या है?", "1631"),
    ("249", "மாமல்லபுரத்தின் வரலாறு", "महाबलीपुरम का इतिहास बताइए", "Pallava"),
    ("241", "ஹம்பியின் வரலாறு", "हम्पी का इतिहास बताइए", "Vijayanagar"),
]


def main():
    rag = RagService.from_settings(load_settings({
        "HTA_LLM_PROVIDER": "ollama", "HTA_GROUNDING_STRICT": "true"}).validate())
    dest = Path(__file__).parents[1] / "reports/p15d-qwen-history.json"
    dest.parent.mkdir(exist_ok=True)
    rows = []
    with patch("hta_core.rag.service.localized_reply", return_value=None):
        for uid, ta, hi, anchor in QUESTIONS:
            for lang, question, lo, high in [("ta", ta, "஀", "௿"), ("hi", hi, "ऀ", "ॿ")]:
                response = rag.query(question, language=lang, top_k=1)
                answer = response.answer
                row = dict(question=question, language=lang, answer=answer.text,
                           generated=response.meta["llm_called"], grounded=answer.grounded,
                           cited=answer.cited_sources == (1,), flags=answer.grounding["flags"],
                           correct_site=response.sources[0].unesco_id == uid,
                           script=any(lo <= c <= high for c in answer.text),
                           review_anchor=anchor)
                rows.append(row)
                print(uid, lang, row["grounded"], row["flags"], flush=True)
                dest.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
