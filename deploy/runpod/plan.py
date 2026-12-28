"""Render a Runpod REST v2 request locally. Never create resources."""
import argparse
import json
from pathlib import Path
import re


def plan(origin, digest, dc, volume, gpu, mode="auto"):
    base = json.loads(Path(__file__).with_name("template.v2.json").read_text("utf8"))
    if origin != base["env"]["HTA_CORS_ORIGINS"] or not re.fullmatch(
            r"https://[a-z0-9-]+(?:[.][a-z0-9-]+)+", origin):
        raise ValueError("Use the reviewed frontend origin in the template")
    if not re.fullmatch("sha256:[a-f0-9]{64}", digest) or base["image"] != "ghcr.io/rags4/hta-api@" + digest:
        raise ValueError("Supply the verified image digest from the template")
    if not all(x.strip() for x in (dc, volume, gpu)) or mode not in ("auto", "preloaded"):
        raise ValueError("Missing placement or invalid model mode")
    env = dict(base["env"], HTA_CORS_ORIGINS=origin, HTA_MODEL_LOAD_MODE=mode)
    return dict(name=base["name"], image="ghcr.io/rags4/hta-api@" + digest,
                disk=base["disk"], cloud="SECURE", dataCenterIds=[dc],
                gpu=dict(id=gpu, count=1), startSsh=False, startJupyter=False,
                ports=["8010/http"], env=env,
                mounts=dict(network=[dict(volumeId=volume, path="/workspace")]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("origin", "digest", "dc", "volume", "gpu"):
        parser.add_argument("--" + field, required=True)
    parser.add_argument("--mode", choices=["auto", "preloaded"], default="auto")
    print(json.dumps(plan(**vars(parser.parse_args())), indent=2))
