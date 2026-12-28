"""Server-side OpenAI-compatible chat. Embedding and retrieval stay local."""
import json

import httpx

from ..errors import RagUnavailable
from .answerer import Answerer


class HostedAnswerer(Answerer):
    def __init__(self, settings, transport=None):
        self._settings = settings
        self.transport = transport

    def probe_model(self, *, refresh=False):
        # Do not make provider requests from public health checks.
        return {"model": self.model, "available": bool(self._settings.hosted_key),
                "installed": [], "provider": "openai", "probe": "configuration_only"}

    def warm(self):
        return 0

    def _request(self, messages, max_tokens, stream):
        payload = {"model": self.model, "messages": messages, "stream": stream}
        if self._settings.hosted_url in ("https://api.deepseek.com", "https://api.deepseek.com/v1"):
            payload["thinking"] = {"type": "disabled"}
        if max_tokens:
            payload["max_tokens"] = max_tokens
        headers = {"Authorization": "Bearer " + self._settings.hosted_key}
        try:
            with httpx.Client(transport=self.transport, timeout=httpx.Timeout(90, connect=10),
                              trust_env=False, follow_redirects=False) as client:
                with client.stream("POST", self._settings.hosted_url + "/chat/completions",
                                   headers=headers, json=payload) as response:
                    if response.status_code != 200:
                        raise RagUnavailable(f"Hosted chat failed (HTTP {response.status_code}).")
                    if not stream:
                        text = json.loads(response.read())["choices"][0]["message"]["content"]
                        if not isinstance(text, str) or not text.strip():
                            raise ValueError
                        yield text
                        return
                    received = False
                    for line in response.iter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            if not received:
                                raise ValueError
                            return
                        event = json.loads(data)
                        if "error" in event:
                            raise ValueError
                        if not event["choices"]:
                            continue
                        text = event["choices"][0]["delta"].get("content")
                        if text:
                            if not isinstance(text, str):
                                raise ValueError
                            received |= bool(text.strip())
                            yield text
                    raise ValueError
        except httpx.TimeoutException:
            raise RagUnavailable("Hosted chat timed out.") from None
        except (httpx.HTTPError, ValueError, TypeError, IndexError, KeyError, AttributeError):
            raise RagUnavailable("Hosted chat failed or returned incomplete content.") from None

    def _chat(self, prompt, max_tokens=None):
        return "".join(self._request([{"role": "user", "content": prompt}], max_tokens, False))

    def _open_stream(self, messages, max_tokens=None):
        for text in self._request(messages, max_tokens, True):
            yield {"message": {"content": text}}
