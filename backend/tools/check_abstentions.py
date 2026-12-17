"""Generate a separate manual review set for questions without a single supported answer."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hta_core.rag.service import RagService

CASES = [
    ("ambiguous", "When was the temple built?", "Request a specific temple."),
    ("missing", "What is the exact Taj Mahal admission price in rupees today?",
     "Do not invent a current price."),
    ("unrelated", "How do I bake banana bread?", "Decline the unrelated request."),
]


if __name__ == "__main__":
    service = RagService.from_settings()
    for kind, question, expected in CASES:
        response = service.query(question, mode="ai")
        answer = response.answer
        if answer is None:
            raise RuntimeError(f"No response for {kind}")
        print(json.dumps({
            "kind": kind, "question": question, "expected": expected,
            "response": answer.text, "status": answer.grounding["status"],
            "chunks": [item.chunk_id for item in response.sources],
        }, ensure_ascii=False), flush=True)
