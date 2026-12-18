"""Deterministic grounding checks for generated answers.

Why this module exists
----------------------
`qwen3:8b` producing text is not evidence that the text is supported. This
module scores an answer against the *retrieved context that produced it* and
returns a machine-readable verdict. It makes **no** model call and adds no
dependency: five lexical checks, all explaining themselves in `flags`.

Checks
------
G1  citation present        the answer cites at least one [Source N]
G2  citation valid          every cited N is within 1..len(sources)
G3  numbers supported       multi-digit numbers occur in cited evidence
G4  entities supported      every capitalised term in the answer occurs in the
                            cited evidence
G5  lexical coverage        share of the answer's content words that occur in
                            the cited evidence

A verdict is `grounded` only when all five hold.

What this CANNOT do (documented limitation, surfaced in the API payload)
-----------------------------------------------------------------------
1. It is lexical, not entailment. "This temple was NOT built by Rajaraja I"
   reuses the same words as the context and passes.
2. A fabricated sentence that reuses context vocabulary, with no new number and
   no new proper noun, passes G3-G5.
3. Coverage favours short answers; a terse wrong answer can clear G5.
4. Entity matching is permissive (substring, case-insensitive): "Chola" in the
   context satisfies "Chola dynasty" in the answer.
5. Thresholds are heuristics tuned on ten sample queries, not calibrated against
   a labelled entailment set.
6. It is a tripwire for the common failure mode (invented dates, invented site
   names), NOT a guarantee of factual correctness.

`HTA_GROUNDING_STRICT`
----------------------
False (advisory): the checks always run and the verdict is always
reported, but the response is never blocked or rewritten. `answer.text` is
returned exactly as the model produced it; `answer.grounded` and
`answer.grounding.flags` tell the client what to trust. A request never fails
because of grounding.

True (default, blocking): if the verdict is not `grounded`, the answer text is withheld
and replaced by `WITHHELD_ANSWER_TEXT`, `answer.withheld` is true and
`grounding.status` becomes "blocked". Retrieval mode is unaffected either way.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Iterable, Sequence

from .types import RetrievedChunk

WITHHELD_ANSWER_TEXT = (
    "The generated answer could not be verified against the retrieved sources, "
    "so it has been withheld. Switch to retrieved information only to read the "
    "original UNESCO text, or rephrase the question."
)

_CITATION = re.compile(r"\[Source\s+(\d+)\]")
_NUMBER = re.compile(r"\d+(?:,\d{3})*(?:\.\d+)?")
_ENTITY = re.compile(r"\b[A-ZÀ-ÖØ-Þ][^\W\d_]+(?:\s+[A-ZÀ-ÖØ-Þ][^\W\d_]+)*\b")
def _words(text: str) -> list[str]:
    """Keep combining marks with their base letters in Indic and other scripts."""
    chars = (c if c.isalnum() or unicodedata.category(c).startswith("M") else " "
             for c in unicodedata.normalize("NFC", text.lower()))
    return "".join(chars).split()


_CATALOGUE_LABEL = re.compile(r"\bworld heritage(?: (?:property|site))?\b", re.I)

_STOPWORDS = frozenset(
    """a an the and or but if then than that this these those it its is are was were
    be been being of in on at to for from by with without into over under as such not
    no nor so very can could may might will would shall should do does did has have had
    also more most other some any each both either neither there their they them he she
    his her we our you your i me my which who whom whose what when where why how about
    between during before after above below up down out off again further once here all
    own same too just now s t don""".split()
)

_SENTENCE_STARTERS = frozenset(
    """the this that these those it its they their there however additionally
    furthermore moreover according based using given in on at as for you your we our i
    a an such while although because if when where which who what also""".split()
)

_INSUFFICIENT_MARKERS = (
    "could not find",
    "not enough information",
    "insufficient",
    "no relevant information",
    "unable to find",
    "does not contain",
    "context does not",
)

# Single digits are too noisy to police (e.g. "8th century"); two or more digits
# covers the real fabrication risk: years, areas, heights, counts.
_MIN_NUMBER_LENGTH = 2


@dataclass(frozen=True, slots=True)
class GroundingReport:
    """Verdict plus the evidence behind it."""

    status: str
    is_grounded: bool
    coverage: float
    entity_support: float
    unsupported_numbers: tuple[str, ...]
    invalid_citations: tuple[int, ...]
    cited_sources: tuple[int, ...]
    flags: tuple[str, ...]
    thresholds: dict[str, float]
    withheld: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "grounded": self.is_grounded,
            "coverage": round(self.coverage, 4),
            "entity_support": round(self.entity_support, 4),
            "unsupported_numbers": list(self.unsupported_numbers),
            "invalid_citations": list(self.invalid_citations),
            "cited_sources": list(self.cited_sources),
            "flags": list(self.flags),
            "thresholds": {k: round(v, 4) for k, v in self.thresholds.items()},
            "withheld": self.withheld,
            "limitations": (
                "Lexical checks only: they detect unsupported numbers, unknown names "
                "and missing citations, but cannot detect meaning inversion or "
                "paraphrased fabrication. Not a guarantee of factual correctness."
            ),
        }


def _content_tokens(text: str) -> list[str]:
    return [
        word
        for word in _words(text)
        if len(word) >= 3 and word not in _STOPWORDS
    ]


def _context_text(sources: Sequence[RetrievedChunk]) -> str:
    """Passages and catalogue fields visible to the reader."""
    parts: list[str] = []
    for source in sources:
        parts.extend([source.site_name or "", source.country or "", source.category or ""])
        parts.append(source.text)
    return "\n".join(parts).lower()


def _entities(answer_text: str) -> list[str]:
    """Capitalised terms worth verifying, de-duplicated, order preserved."""
    seen: set[str] = set()
    found: list[str] = []
    for match in _ENTITY.findall(answer_text):
        term = match.strip()
        first, _, rest = term.partition(" ")
        if rest and first.lower() in {"the", "a", "an"}:
            term = rest
        lowered = term.lower()
        if len(term) < 3 or lowered in _SENTENCE_STARTERS or lowered in _STOPWORDS:
            continue
        if lowered in seen:
            continue
        seen.add(lowered)
        found.append(term)
    return found


def _numbers(text: str) -> list[str]:
    numbers: list[str] = []
    for raw in _NUMBER.findall(text):
        normalised = raw.replace(",", "").strip()
        if len(normalised) >= _MIN_NUMBER_LENGTH and normalised not in numbers:
            numbers.append(normalised)
    return numbers


def _reports_insufficient(answer_text: str) -> bool:
    lowered = answer_text.lower()
    return any(marker in lowered for marker in _INSUFFICIENT_MARKERS)


def validate_grounding(
    answer_text: str,
    sources: Sequence[RetrievedChunk],
    question: str,
    *,
    min_coverage: float = 0.55,
    min_entity_support: float = 0.85,
) -> GroundingReport:
    """Score one answer against the context that produced it."""
    thresholds = {"coverage": min_coverage, "entity_support": min_entity_support}
    empty = GroundingReport(
        status="empty",
        is_grounded=False,
        coverage=0.0,
        entity_support=0.0,
        unsupported_numbers=(),
        invalid_citations=(),
        cited_sources=(),
        flags=("empty_answer",),
        thresholds=thresholds,
    )
    if not (answer_text or "").strip():
        return empty

    if not sources:
        return GroundingReport(
            status="no_context",
            is_grounded=False,
            coverage=0.0,
            entity_support=0.0,
            unsupported_numbers=(),
            invalid_citations=(),
            cited_sources=(),
            flags=("no_context",),
            thresholds=thresholds,
        )

    cited = tuple(sorted({int(m) for m in _CITATION.findall(answer_text)}))
    invalid = tuple(n for n in cited if n < 1 or n > len(sources))
    context = _context_text([sources[n - 1] for n in cited if n not in invalid])
    evidence_numbers = set(_numbers(context))

    body = _CITATION.sub(" ", answer_text)

    unsupported: list[str] = []
    for number in _numbers(body):
        if number in evidence_numbers:
            continue
        unsupported.append(number)

    # "The <site> World Heritage property" wraps a name with catalogue
    # wording. Exclude the label without accepting arbitrary question text.
    claims = _CATALOGUE_LABEL.sub(" ", body)
    entities = _entities(claims)
    supported_entities = [
        term for term in entities if term.lower() in context
    ]
    entity_support = (
        len(supported_entities) / len(entities) if entities else 1.0
    )

    tokens = _content_tokens(claims)
    if tokens:
        context_tokens = set(_words(context))
        covered = sum(1 for token in tokens if token in context_tokens)
        coverage = covered / len(tokens)
    else:
        coverage = 0.0

    flags: list[str] = []
    if not body.strip(" \t\r\n.,;:!?"):
        flags.append("empty_answer")
    if not cited:
        flags.append("no_citation")
    if invalid:
        flags.append("invalid_citation")
    if unsupported:
        flags.append("unsupported_numeric")
    if entity_support < min_entity_support:
        flags.append("low_entity_support")
    if coverage < min_coverage:
        flags.append("low_coverage")

    insufficient = _reports_insufficient(answer_text)
    if insufficient:
        flags.append("insufficient_context")

    is_grounded = not flags
    if is_grounded:
        status = "grounded"
    elif insufficient:
        status = "insufficient"
    else:
        status = "warning"

    return GroundingReport(
        status=status,
        is_grounded=is_grounded,
        coverage=coverage,
        entity_support=entity_support,
        unsupported_numbers=tuple(unsupported),
        invalid_citations=invalid,
        cited_sources=cited,
        flags=tuple(flags),
        thresholds=thresholds,
    )
