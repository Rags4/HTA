"""Replay grounding against the exact chunk IDs saved by evaluate_accuracy."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hta_core.assets import MAPPING, verify_file
from hta_core.config import load_settings
from hta_core.rag.grounding import validate_grounding
from hta_core.rag.types import RetrievedChunk


def review(report: Path, evidence: bool) -> None:
    settings = load_settings()
    verify_file(MAPPING, settings.mapping_path)
    mapping = json.loads(settings.mapping_path.read_text("utf8"))
    chunks = {row["chunk_id"]: RetrievedChunk(score=0, **row) for row in mapping}
    data = json.loads(report.read_text("utf8"))
    passed = answered = supported = 0
    for row in data["results"]:
        if not row["answer"]:
            print(row["id"], "NO ANSWER")
            continue
        answered += 1
        sources = [chunks[key] for key in row["chunks"]]
        verdict = validate_grounding(row["answer"], sources, row["question"],
                                     min_coverage=settings.grounding_min_coverage,
                                     min_entity_support=settings.grounding_min_entity_support)
        passed += int(verdict.is_grounded)
        cited = [sources[n - 1] for n in verdict.cited_sources if 1 <= n <= len(sources)]
        same_property = bool(cited) and not verdict.invalid_citations and all(
            item.unesco_id == row["expected_id"] for item in cited
        )
        supported += int(same_property)
        print(row["id"], verdict.status, verdict.flags, round(verdict.coverage, 2),
              "check references" if not same_property else "")
        if evidence:
            print(row["question"], row["answer"], sep="\n")
            for source in cited:
                print(source.chunk_id, source.site_name, source.country, source.category)
                if row["kind"] == "topic":
                    print(source.text)
    print(f"Grounded {passed}/{answered}. All cited IDs match target {supported}/{answered}.")
    if answered != data["ai_requested"]:
        raise SystemExit("Incomplete AI run")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--evidence", action="store_true")
    args = parser.parse_args()
    review(args.report, args.evidence)
