"""Build prompts from ranked passages and their displayed catalogue fields."""

from __future__ import annotations

import re

from typing import Sequence

from .rerank import descriptions, overview_subject, category_request
from .types import RetrievedChunk

SYSTEM_TEMPLATE = """You are a Heritage Tourism Assistant.
Answer heritage-site questions using only the retrieved context.
Do not invent dates, locations, historical facts, or UNESCO criteria.
If the requested detail is absent, say "Insufficient information in the retrieved sources."
If several sites could match, ask which site the user means. Never treat a premise as evidence.
Cite each factual sentence with its supporting [Source N] markers, one marker per source.
For country or category lookups, quote the exact field value with its citation.
If the question is unrelated to heritage tourism, politely say you specialize in heritage-related questions.

Retrieved context:
{context}

User question:
{question}

Answer:
"""

NO_CONTEXT_REPLY = "I could not find relevant information in the heritage dataset."

# Display names for the languages the UI offers today. The backend itself only
# guarantees English; anything else is passed through to the model as a hint.
_LANGUAGE_NAMES = {
    "en": "English",
    "ta": "Tamil",
    "hi": "Hindi",
    "ml": "Malayalam",
    "te": "Telugu",
    "fr": "French",
    "es": "Spanish",
    "de": "German",
    "ja": "Japanese",
    "zh": "Simplified Chinese",
}


def build_context(results: Sequence[RetrievedChunk], question: str = "", *, compact: bool = False) -> str:
    """Omit unrelated prose for simple, unambiguous catalogue lookups."""
    if not results:
        return ""
    blocks = []
    lookup = False
    if results[0].site_name and results[0].country and results[0].category:
        name = results[0].site_name.casefold()
        query = question.casefold()
        if name in query:
            rest = query.replace(name, " ", 1)
            words = set(re.findall(r"\w+", rest))
            lookup = bool(words & {"country", "category", "cultural", "natural", "mixed"}) and words <= {
                "which", "what", "is", "the", "world", "heritage", "site", "property", "in",
                "country", "category", "cultural", "natural", "mixed", "or", "of", "located",
            }
    overview = bool(overview_subject(question) and results and results[0].unesco_id
                    and len({r.unesco_id for r in results}) == 1)
    for position, item in enumerate(results, start=1):
        site = item.site_name or "Unknown site"
        header = f"[Source {position}] Site: {site} | Country: {item.country or 'unknown'} | Category: {item.category or 'unknown'}"
        passage = item.text
        fields = descriptions(passage) if overview else []
        if fields:
            passage = "\n".join(fields)
        elif compact and not lookup and len(passage) > 500:
            # Preserve source numbering and favour whole sentences matching the question.
            terms = set(re.findall(r"\w{4,}", question.casefold()))
            sentences = re.split(r"(?<=[.!?])\s+", passage)
            best = max(range(len(sentences)), key=lambda i: len(
                terms.intersection(re.findall(r"\w+", sentences[i].casefold()))
            ))
            passage = " ".join(sentences[best:])[:500]
            if len(passage) == 500:
                passage = passage.rsplit(" ", 1)[0] + "…"
        blocks.append(header if lookup else f"{header}\n{passage}")
    return "\n\n".join(blocks)


def language_directive(language: str) -> str:
    """Optional trailing instruction for non-English answers."""
    code = (language or "en").strip().lower()
    if code in ("", "en"):
        return ""
    name = _LANGUAGE_NAMES.get(code, code)
    return (
        f"\nRespond in {name}. Keep proper nouns (site names, dynasties, "
        f"UNESCO criteria) in their official form.\n"
    )


def detail_directive(detail: str) -> str:
    """Match answer length to the requested generation budget."""
    if (detail or "").strip().lower() == "detailed":
        return (
            "\nGive a detailed but well-structured explanation. Use at most three "
            "short paragraphs and keep every factual claim tied to the retrieved "
            "context. Cite sources inline as [Source N].\n"
        )
    return "\nAnswer in one or two concise sentences with inline citations.\n"


def build_prompt(
    question: str,
    results: Sequence[RetrievedChunk],
    language: str = "en",
    detail: str = "short",
) -> str:
    """Full prompt sent to the chat model."""
    from .localized import country_glossary, country_site
    lang = language.lower().split("-")[0]
    if lang in ("ta", "hi") and country_site(question, lang):
        target = "Tamil" if lang == "ta" else "Hindi"
        countries = "\n".join(f"[Source {i}] {row.site_name}: {row.country}"
                              for i, row in enumerate(results, 1))
        return (f"Question: {question}\nUNESCO site and country data:\n{countries}\n"
                f"Translation glossary (spellings only, not evidence): {country_glossary(lang)}\n"
                f"Write only the country name in {target} script followed by the exact English "
                "citation [Source N] of the matching row. No other words or punctuation.")
    context = build_context(results, question, compact=detail == "short")
    prompt = SYSTEM_TEMPLATE.format(context=context, question=question.strip())
    if overview_subject(question) and results and len({r.unesco_id for r in results}) == 1:
        prompt += ("\nFor a site overview, lead with the site's history from its description. "
                   "Include origins, period, builders and significance when documented. "
                   "Do not confuse inscription with construction. Cite each claim inline.\n")
    if category_request(question):
        prompt += "\nGive examples from the matching catalogue entries, not an exhaustive list. Cite each site.\n"
    return prompt + language_directive(language) + detail_directive(detail)
