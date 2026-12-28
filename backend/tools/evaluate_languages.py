"""Offline Qwen comparison. Report catalogue answers separately from model calls."""
import argparse
import json
from pathlib import Path
import re
import time

from hta_core.config import load_settings
from hta_core.rag.service import RagService

CASES = [
    ("252", "Taj Mahal", ("India", "இந்தியா", "भारत")),
    ("668", "Angkor", ("Cambodia", "கம்போ", "कंबोडिया")),
    ("274", "Historic Sanctuary of Machu Picchu", ("Peru", "பெரு", "पेरू")),
]
LANGS = [
    ("en", "Which country is {} in?", "[a-zA-Z]"),
    ("ta", "{} எந்த நாட்டில் உள்ளது?", "[஀-௿]"),
    ("hi", "{} किस देश में है?", "[ऀ-ॿ]"),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", action="store_true", help="Compare Qwen directly on the same evidence")
    args = parser.parse_args()
    cfg = load_settings({"HTA_LLM_PROVIDER": "ollama", "HTA_GROUNDING_STRICT": "true"}).validate()
    rag = RagService.from_settings(cfg)
    report = Path(__file__).parents[1] / "reports" / "p15c-languages.json"
    if args.model:
        report = report.with_name("p15c-qwen.json")
    report.parent.mkdir(exist_ok=True)
    rows = []
    if args.model:
        # Isolate model performance without changing the application or disabling grounding.
        from unittest.mock import patch
        with patch("hta_core.rag.service.localized_reply", return_value=None):
            return evaluate(rag, report, rows)
    return evaluate(rag, report, rows)


def evaluate(rag, report, rows):
    for uid, site, terms in CASES:
        for i, (lang, template, script) in enumerate(LANGS):
            start = time.monotonic()
            row = dict(lang=lang, site=site, passed=False)
            try:
                reply = rag.query(template.format(site), language=lang, top_k=1)
                text = reply.answer.text
                row.update(answer=text, generated=bool(reply.meta["llm_called"]),
                           retrieved=bool(reply.sources and reply.sources[0].unesco_id == uid),
                           grounded=reply.answer.grounded, cited="[Source 1]" in text,
                           fact=terms[i].lower() in text.replace("कम्बोडिया", "कंबोडिया").lower(),
                           script=bool(re.search(script, text)))
                row["passed"] = all(row[k] for k in ("retrieved","grounded","cited","fact","script"))
            except Exception as exc:
                row["error"] = type(exc).__name__
            row["seconds"] = round(time.monotonic() - start, 2)
            rows.append(row)
            report.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8")
            print(lang, site, row["passed"], row.get("generated"), row["seconds"], flush=True)
    raise SystemExit(int(not all(r["passed"] for r in rows)))


if __name__ == "__main__":
    main()
