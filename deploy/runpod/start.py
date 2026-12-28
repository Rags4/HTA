"""Run the private Ollama daemon and HTA API in one GPU Pod."""
import os
import signal
import subprocess
import time
from urllib.request import urlopen

if not os.environ.get("HTA_CORS_ORIGINS", "").startswith("https://"):
    raise SystemExit("Set HTA_CORS_ORIGINS to the HTTPS frontend origin before startup.")


from hta_core.config import load_settings

settings = load_settings().validate()
models = [settings.embed_model]
if settings.llm_provider == "ollama":
    models.append(settings.chat_model)
load_mode = os.getenv("HTA_MODEL_LOAD_MODE", "auto")
if load_mode not in {"auto", "preloaded"}:
    raise SystemExit("Invalid HTA_MODEL_LOAD_MODE")


def stop(*_):
    raise SystemExit(0)


signal.signal(signal.SIGTERM, stop)
daemon = subprocess.Popen(["ollama", "serve"])
api = None
try:
    for _ in range(60):
        if daemon.poll() is not None:
            raise SystemExit("Ollama exited")
        try:
            with urlopen("http://127.0.0.1:11434/api/tags", timeout=2):
                break
        except OSError:
            time.sleep(1)
    else:
        raise SystemExit("Ollama startup timed out")
    for model in models:
        if subprocess.run(["ollama", "show", model], stdout=subprocess.DEVNULL).returncode:
            if load_mode == "preloaded":
                raise SystemExit(f"Preloaded model missing: {model}")
            subprocess.run(["ollama", "pull", model], check=True)
    if os.getenv("HTA_REQUIRE_GPU") == "true":
        from hta_core.gpu import verify_gpu
        verify_gpu(models)
    api = subprocess.Popen(["python", "-m", "hta_api"])
    while api.poll() is None and daemon.poll() is None:
        time.sleep(1)
    raise SystemExit(api.returncode or 1)
finally:
    for child in (api, daemon):
        if child and child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
