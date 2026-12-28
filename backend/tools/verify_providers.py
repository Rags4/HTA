"""Exercise the hosted client without provider requests or credentials."""
import json
import unittest
import os
import runpy
from pathlib import Path
from unittest.mock import patch
from unittest.mock import Mock

import httpx

from hta_core.config import load_settings
from hta_core.errors import ConfigurationError, RagUnavailable
from hta_core.rag.hosted import HostedAnswerer
from hta_core.rag.service import RagService
from hta_core.rag.types import RetrievedChunk

ENV = dict(HTA_LLM_PROVIDER="openai", HTA_LLM_BASE_URL="https://example.invalid/v1",
           HTA_LLM_API_KEY="fake-secret", HTA_CHAT_MODEL="test-model", HTA_GROUNDING_STRICT="true")
TEXT = "Taj Mahal is in India [Source 1]."


class Provider(unittest.TestCase):
    def setUp(self):
        self.settings = load_settings(ENV).validate()

    def client(self, fn):
        return HostedAnswerer(self.settings, httpx.MockTransport(fn))

    def test_config(self):
        self.assertEqual(load_settings({}).llm_provider, "ollama")
        self.assertNotIn("fake-secret", repr(self.settings))
        for key in ("HTA_LLM_API_KEY", "HTA_CHAT_MODEL", "HTA_LLM_BASE_URL"):
            with self.assertRaises(ConfigurationError):
                load_settings({**ENV, key: ""}).validate()
        with self.assertRaises(ConfigurationError):
            load_settings({**ENV, "HTA_LLM_BASE_URL": "http://example.invalid"}).validate()

    def test_service(self):
        calls = []
        def handle(request):
            self.assertEqual(request.url.path, "/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"], "Bearer fake-secret")
            body = json.loads(request.content)
            self.assertEqual(body["model"], "test-model")
            self.assertIn("India", body["messages"][0]["content"])
            calls.append(body["stream"])
            if body["stream"]:
                event = json.dumps({"choices": [{"delta": {"content": TEXT}}]})
                return httpx.Response(200, text=f"data: {event}\n\ndata: [DONE]\n\n")
            return httpx.Response(200, json={"choices": [{"message": {"content": TEXT}}]})
        retriever = Mock()
        retriever.retrieve.return_value = [RetrievedChunk("1", TEXT, .9, {"name_en": "Taj Mahal"})]
        store = Mock(size=1, dimension=1024)
        store.unesco_ids.return_value = {"1"}
        service = RagService(self.settings, store, Mock(), retriever, self.client(handle))
        q = "Where is the Taj Mahal?"
        self.assertIsNone(service.query(q, mode="retrieval").answer)
        self.assertFalse(calls)
        self.assertTrue(service.query(q).answer.grounded)
        self.assertTrue(list(service.stream_answer(q))[-1]["data"]["grounded"])
        self.assertEqual(calls, [False, True])

    def test_deepseek(self):
        def handle(request):
            self.assertEqual(str(request.url), "https://api.deepseek.com/chat/completions")
            data = json.loads(request.content)
            self.assertEqual(data["thinking"], {"type": "disabled"})
            self.assertEqual(data["model"], "deepseek-flash")
            self.assertEqual(data["max_tokens"], 128)
            return httpx.Response(200, json={"choices": [{"message": {"content": TEXT}}]})
        cfg = self.settings.with_overrides(hosted_url="https://api.deepseek.com", chat_model="deepseek-flash")
        self.assertEqual(HostedAnswerer(cfg, httpx.MockTransport(handle))._chat("test", 128), TEXT)

    def test_errors(self):
        def timeout(request):
            raise httpx.ReadTimeout("fake-secret")
        for fn in (timeout, lambda r: httpx.Response(401, text="fake-secret"),
                   lambda r: httpx.Response(429), lambda r: httpx.Response(200, text="bad")):
            with self.assertRaises(RagUnavailable) as ctx:
                self.client(fn)._chat("hello")
            self.assertNotIn("fake-secret", str(ctx.exception))

    def test_container_modes(self):
        script = Path(__file__).resolve().parents[2] / "deploy/runpod/start.py"
        for mode, provider, expected in (
            ("auto", ENV, ["bge-m3"]),
            ("auto", {}, ["bge-m3", "qwen3:8b"]),
            ("preloaded", {}, []),
        ):
            env = dict(provider, HTA_CORS_ORIGINS="https://example.invalid", HTA_MODEL_LOAD_MODE=mode)
            with (patch.dict(os.environ, env, clear=True), patch("signal.signal"),
                  patch("urllib.request.urlopen"), patch("subprocess.Popen") as proc,
                  patch("subprocess.run") as run):
                run.return_value.returncode = 1
                proc.return_value.poll.side_effect = [None, 1, 1, 1]
                with self.assertRaises(SystemExit) as stop:
                    runpy.run_path(str(script))
                pulls = [c.args[0][-1] for c in run.call_args_list if c.args[0][1] == "pull"]
                self.assertEqual(pulls, expected)
                if mode == "preloaded":
                    self.assertIn("Preloaded model missing", str(stop.exception))
                else:
                    self.assertEqual(proc.call_args_list[-1].args[0], ["python", "-m", "hta_api"])

    def test_truncated_stream(self):
        with self.assertRaises(RagUnavailable):
            list(self.client(lambda r: httpx.Response(200, text='data: {"choices":[]}'))._open_stream([]))


if __name__ == "__main__":
    unittest.main()
