"""Catalogue constraints and passage reranking shared by both assistant modes."""
import re

from .types import RetrievedChunk


def overview_subject(question: str) -> str:
    match = re.fullmatch(
        r"(?:please )?(?:can you )?(?:tell me about|describe|give me an overview of|give me a brief history of|"
        r"tell me (?:about )?the history of|what is the history of|history of)"
        r"\s+(?:the )?(.+?)\s*[?.!]*", question.strip(), re.I)
    return match[1].casefold().strip() if match else ""


def category_request(question: str) -> str:
    match = re.fullmatch(
        r"(?:(?:which|what) (?:sites|properties) are|(?:list|show|show me|name|give me)(?: some| the| examples of)?)"
        r" (natural|cultural|mixed)(?: world)? heritage(?: sites| properties)?[?.!]*",
        question.strip(), re.I)
    return match[1].casefold() if match else ""


def descriptions(text: str) -> list[str]:
    fields = re.findall(r"(?:^|\n)(?:Short Description|Description):\s*([^\n]+)", text)
    return list(dict.fromkeys(field.strip() for field in fields if field.strip()))


def site_passages(pool: list[RetrievedChunk], subject: str, generic: frozenset[str]) -> list[RetrievedChunk]:
    """Resolve against all indexed titles. Avoid guessing between shared names."""
    exact, partial = set(), set()
    for row in pool:
        name = (row.site_name or "").casefold()
        if not name or not row.unesco_id:
            continue
        if name.removeprefix("the ") == subject:
            exact.add(row.unesco_id)
        elif len(subject) >= 5 and subject not in generic and subject in re.findall(r"\w+", name):
            partial.add(row.unesco_id)
    ids = exact or partial
    if len(ids) != 1:
        return []
    rows = [r for r in pool if r.unesco_id in ids]
    def rank(row):
        history = re.search(r"\b(?:built|founded|constructed|dynasty|centur(?:y|ies)|established)\b", row.text, re.I)
        return (not descriptions(row.text), not history, -row.score)
    return sorted(rows, key=rank)
