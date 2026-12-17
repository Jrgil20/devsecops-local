"""Download the model set chosen for the DevSecOps Local project.

Network measured from the Spark and the laptop: ~1.66 MB/s to Hugging Face.
Priority order: cached 1.5B base for training, small embedding model, then the
optional 7B comparison. The VLM (Gemma 3 4B + mmproj) is already on the Spark.
"""

import os
import sys
import time

from huggingface_hub import hf_hub_download, snapshot_download

BASE = os.environ.get("MODELS_DIR", "models")
os.makedirs(BASE, exist_ok=True)


def step(name, fn):
    start = time.time()
    print(f"[{time.strftime('%H:%M:%S')}] START {name}", flush=True)
    path = fn()
    elapsed = time.time() - start
    print(f"[{time.strftime('%H:%M:%S')}] DONE {name} in {elapsed / 60:.1f} min -> {path}", flush=True)


def bge():
    return hf_hub_download(
        repo_id="CompendiumLabs/bge-m3-gguf",
        filename="bge-m3-f16.gguf",
        local_dir=os.path.join(BASE, "bge-m3"),
    )


def reviewer_qa_security_gguf():
    return hf_hub_download(
        repo_id="iknowkungfubar/hermes-qa-security-reviewer-Qwen3.5-4B-GGUF",
        filename="hermes-qa-security-reviewer-qwen3.5-4b-Q5_K_M.gguf",
        local_dir=os.path.join(
            os.path.expanduser("~"), "models", "hermes-qa-security-reviewer-qwen3.5-4b"
        ),
    )


def coder7b_gguf():
    return hf_hub_download(
        repo_id="Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
        filename="qwen2.5-coder-7b-instruct-q4_k_m.gguf",
        local_dir=os.path.join(BASE, "qwen2.5-coder-7b-gguf"),
    )


def coder7b_hf():
    return snapshot_download(
        repo_id="Qwen/Qwen2.5-Coder-7B-Instruct",
        local_dir=os.path.join(BASE, "qwen2.5-coder-7b"),
        allow_patterns=["*.safetensors", "*.json", "*.model", "*.txt", "*.md"],
        max_workers=4,
    )


STEPS = [
    ("reviewer-qa-security-lora", reviewer_qa_security_gguf),
    ("bge-m3-f16", bge),
    ("qwen2.5-coder-7b-gguf-q4_k_m", coder7b_gguf),
]
# The 15 GB 7B HF base is opt-in: at ~1.66 MB/s it is a ~2.5 h download and the
# guaranteed trainable path is the cached 1.5B base. Enable only if there is time.
if os.environ.get("WITH_7B_BASE") == "1":
    STEPS.append(("qwen2.5-coder-7b-hf", coder7b_hf))

if __name__ == "__main__":
    only = sys.argv[1] if len(sys.argv) > 1 else None
    failed = []
    for name, fn in STEPS:
        if only and only not in name:
            continue
        try:
            step(name, fn)
        except Exception as exc:  # keep going so one repo does not block the rest
            print(f"[{time.strftime('%H:%M:%S')}] FAIL {name}: {exc}", flush=True)
            failed.append(name)
    print("[DONE] failures=" + (",".join(failed) if failed else "none"), flush=True)
