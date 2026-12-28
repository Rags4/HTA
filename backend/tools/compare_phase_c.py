"""Bounded chat comparison. Local by default. Hosted requires explicit provider host."""
import argparse
from dataclasses import replace
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

from hta_core.config import load_settings
from hta_core.rag.hosted import HostedAnswerer
from hta_core.rag.service import RagService
from hta_core.rag.prompt import build_prompt

ROOT = Path(__file__).resolve().parents[1]
QUESTION = "Which country is the Taj Mahal in?"


class LocalQwen(HostedAnswerer):
    """Match native Ollama think=False for this Qwen3 protocol comparison."""
    def _request(self, messages, max_tokens, stream):
        return super()._request([*messages, {"role": "user", "content": "/no_think"}], max_tokens, stream)


def hosted_settings(host):
    env = {"HTA_LLM_PROVIDER": "openai", "HTA_GROUNDING_STRICT": "true"}
    if host == "api.deepseek.com":
        env.update(HTA_LLM_BASE_URL="https://api.deepseek.com", HTA_CHAT_MODEL="deepseek-flash")
    for line in (ROOT / ".env").read_text("utf-8-sig").splitlines():
        key, _, value = line.partition("=")
        if host == "api.deepseek.com" and key.strip() != "HTA_LLM_API_KEY":
            continue
        if key.strip() in ("HTA_LLM_API_KEY", "HTA_LLM_BASE_URL", "HTA_CHAT_MODEL"):
            env[key.strip()] = value.strip().strip(chr(34) + chr(39))
    cfg = load_settings(env).validate()
    if urlsplit(cfg.hosted_url).hostname != host:
        raise ValueError("Provider host does not match the approved destination.")
    if host == "api.deepseek.com" and (cfg.hosted_url not in ("https://api.deepseek.com", "https://api.deepseek.com/v1")
                                       or cfg.chat_model != "deepseek-flash"):
        raise ValueError("Only the approved DeepSeek Flash endpoint is supported for this evaluation.")
    return cfg


def measure(service, mode):
    started = time.monotonic()
    data = {"path": mode, "model": service.settings.chat_model}
    try:
        if mode == "query":
            reply = service.query(QUESTION, top_k=1)
            text = reply.answer.text
            grounded = reply.answer.grounded
            called = reply.meta["llm_called"]
        else:
            events = list(service.stream_answer(QUESTION, top_k=1))
            text = "".join(e["data"]["text"] for e in events if e["event"] == "delta")
            grounded = events[-1]["data"]["grounded"]
            called = events[-1]["data"]["llm_called"]
        data.update(grounded=grounded, called=called, answer=text,
                    passed=bool(called and grounded and re.search(r"\bIndia\b", text, re.I)
                                and "[Source 1]" in text))
    except Exception as exc:
        data.update(passed=False, error=type(exc).__name__)
    data["elapsed_s"] = round(time.monotonic() - started, 2)
    return data


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--hosted-host", help="Explicit approved HTTPS hostname. Sends two provider requests.")
    args = parser.parse_args()
    cfg = load_settings({"HTA_GROUNDING_STRICT": "true"}).validate()
    native = RagService.from_settings(cfg)
    if args.hosted_host:
        remote = hosted_settings(args.hosted_host)
        other = RagService.from_settings(remote, store=native.store)
        label = "hosted"
    else:
        # Fixed loopback and dummy credential for local protocol checks only.
        loop = replace(cfg, hosted_url="http://127.0.0.1:11434/v1", hosted_key="local-test")
        other = RagService.from_settings(cfg, store=native.store, answerer=LocalQwen(loop))
        label = "loopback"
    result = {"question": QUESTION, "top_k": 1, "provider": args.hosted_host or "localhost"}
    path = ROOT / "reports" / f"phase-c-{label}.json"
    path.parent.mkdir(exist_ok=True)
    for name, service in (("native", native), (label, other)):
        source = service.retrieve(QUESTION, top_k=1)[0]
        if source.unesco_id != "252":
            raise RuntimeError("Unexpected evidence, stopping before chat")
        if name == "hosted":
            # Bound the payload for the two-request smoke test. Use only public evidence.
            prompt = build_prompt(QUESTION, [source])
            if len(prompt.encode()) > 3000 or service.settings.max_output_tokens_short > 128:
                raise RuntimeError("Smoke-test request budget exceeded")
        result[name] = []
        for mode in ("query", "stream"):
            entry = measure(service, mode)
            result[name].append(entry)
            path.write_text(json.dumps(result, indent=2), encoding="utf8")
            print(name, mode, entry["passed"], entry["elapsed_s"], entry.get("error", ""), flush=True)
    raise SystemExit(int(not all(x["passed"] for k in ("native", label) for x in result[k])))


if __name__ == "__main__":
    main()
