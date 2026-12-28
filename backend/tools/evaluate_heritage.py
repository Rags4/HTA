"""Run the source-bound Tamil/Hindi regression set with local retrieval only."""
from collections import Counter
import json
from pathlib import Path
import re
from unittest.mock import Mock

from hta_core.config import load_settings
from hta_core.rag.localized import resolve
from hta_core.rag.service import RagService


def main():
    dataset = Path(__file__).with_name("heritage_qa.jsonl")
    cases = [json.loads(line) for line in dataset.read_text("utf8").splitlines()]
    if len(set(c["question"] for c in cases)) != 100:
        raise ValueError("Expected 100 unique questions")
    model = Mock()
    model.ensure_model.side_effect = RuntimeError("no verified translation")
    rag = RagService.from_settings(load_settings({"HTA_LLM_PROVIDER": "ollama",
        "HTA_GROUNDING_STRICT": "true"}).validate(), answerer=model)
    for case in cases:
        q, lang = case["question"], case["language"]
        try:
            _, intent = resolve(q, lang)
            if intent != ("country" if case["kind"] == "country" else "history"):
                raise ValueError("wrong intent")
            reply = rag.query(q, language=lang)
            text = reply.answer.text
            ranks = [int(x) for x in re.findall(r"\[Source (\d+)\]", text)]
            if not ranks or any(i < 1 or i > len(reply.sources) for i in ranks):
                raise ValueError("invalid citation")
            for i in ranks:
                source = reply.sources[i-1]
                if source.unesco_id != case["site"]:
                    raise ValueError("wrong site")
                evidence = source.country if intent == "country" else source.text
                if case["anchor"] not in (evidence or ""):
                    raise ValueError("missing evidence")
            if not reply.answer.grounded or case["term"] not in text:
                raise ValueError("missing answer anchor or ungrounded")
            case.update(passed=True, answer=text, citations=ranks)
        except Exception as exc:
            case.update(passed=False, error=str(exc)[:100])
            print(case["site"], lang, case["kind"], case["error"], flush=True)
    target = dataset.parents[1] / "reports/p15d-heritage.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(cases, ensure_ascii=False, indent=2), encoding="utf8")
    print(Counter((c["language"], c["kind"], c["passed"]) for c in cases))
    raise SystemExit(int(not all(c["passed"] for c in cases)))


if __name__ == "__main__":
    main()
