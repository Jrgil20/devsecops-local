---
base_model: Qwen/Qwen3-4B-Instruct
license: apache-2.0
tags: [devsecops, code-review, lora, gguf, llama-cpp, owasp]
---

# DevSecOps Review 4B — Q4_K_M (Qwen3-4B-Instruct + LoRA)

Local pull-request and architecture review assistant for DevSecOps Local. This repository publishes the GGUF Q4_K_M export of a LoRA adapter fine-tuned on `Qwen/Qwen3-4B-Instruct` for strict-JSON review findings over untrusted repository diffs.

> **Deployment note (negative result, D-40):** this LoRA adapter is **not** the reviewer used in the deployed configuration. The measured winner under the frozen contract is the **4B base model + 9B router** (`τ=0.80`). The LoRA artifact is published for reproducibility and as a documented negative result; see the comparison below and `docs/11-analisis-lora-final.md`.

## Artifacts

| File | Size | Quantization | SHA-256 |
|---|---|---|---|
| `devsecops-review-4b-q4_k_m.gguf` | 2,497,278,848 bytes (~2.4 GB) | Q4_K_M (4.95 BPW) | `e415d8e67a86ea23a14781e3fbe4530d2c7c13e954eca90e8229259d23d6e3da` |

Related artifact on the training host (optional, not evaluated in this card): `devsecops-review-1.5b/devsecops-review-q4_k_m.gguf` (941 MB, Q4_K_M), SHA-256 `5bdc5756e7d99eae081c3cda439b977c9a671480bbe80475d676716f432cadba`.

Model weights (`*.gguf`, `*.safetensors`) are never committed to the source repository.

## What it is

- **Base model:** `Qwen/Qwen3-4B-Instruct`, bf16 local checkpoint (`~/models/qwen3-4b-instruct`), no thinking mode (`enable_thinking: false`).
- **Adapter:** PEFT LoRA merged into the base model before export (`merged_model` → f16 GGUF → Q4_K_M).
- **Task:** review a numbered unified diff and return a JSON object with a `findings` array. Each finding uses the frozen review schema: `severity`, `title`, `message`, `suggestion`, `confidence`, `file`, `line`, `evidenceRefs` (citations restricted to the retrieved `[DOC-1]`…`[DOC-5]` documents). Output is capped at 8 findings per PR.
- **Input contract:** retriever `fused` (RRF of 9B prose risks + 9B router over the 17-document normative manifest), `bge-m3` embeddings at port 8089, `bge-reranker-v2-m3` at port 8092, `k=5` complete documents labelled `[DOC-1]`…`[DOC-5]`, deterministic numbered diff with `L<n> | …` lines.
- **Inference:** `llama-server` on `127.0.0.1:8087`, `-c 16384 -np 1 -ngl 99`, JSON Schema strict, `enable_thinking: false`, `maxTokens: 8192`.

## Training recipe

| Parameter | Value |
|---|---|
| Dataset | `train-v3.jsonl` — 198 ChatML rows (169 positive, 29 negative `{"findings": []}`); p50 4,729 / p95 5,183 / max 5,778 tokens; 0 rows truncated at 8,192 |
| Validation | `holdout-v3.jsonl` — 49 synthetic/non-test rows |
| LoRA | `r=16`, `lora_alpha=32`, `lora_dropout=0.05`, bias `none`, targets `q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj` |
| Trainable parameters | 33,030,144 of 4,055,498,240 (0.8145%) |
| Schedule | 3 epochs, 75 optimizer steps, batch size 1, gradient accumulation 8 (effective batch 8), lr `1e-4`, warmup ratio `0.1`, `cosine` scheduler, weight decay `0.01`, max sequence length 8,192 |
| Masking | Assistant-only completion loss masking (`<|im_start|>assistant\n` template); 193/4,905 tokens in the audit sample; no thinking block |
| Memory | Gradient checkpointing enabled (`use_reentrant=False`); peak CUDA memory 22.2 GB |
| `eval_loss` (holdout-v3) | Epoch 1 `0.7152` → Epoch 2 `0.5217` → **Epoch 3 `0.4800`** (best; merged) |
| Export | `merged_model` → `merged-f16.gguf` → `devsecops-review-4b-q4_k_m.gguf` (2.4 GB, 4.95 BPW) |

## Evaluation — Base vs LoRA under the frozen contract

Same harness (`evaluation/run_golden_set.mjs`), same retriever and frozen contract, 10 synthetic golden PRs / 21 seeded defects (7 train PRs for τ calibration, 3 hold-out PRs: PR-005, PR-007, PR-009 with 6 defects). Post-processing: deduplicate by `(file, evidence docId, ±3 lines)`, apply a confidence threshold τ calibrated **only on the 7 train PRs** (excluding PR-005/007/009).

| Metric | 4B base + router 9B (`τ=0.80`) | 4B LoRA + router 9B (`τ=0.00`) | Winner |
|---|---|---|---|
| All Recall (21 defects) | **0.67** | 0.24 | Base |
| All `citedRecall` | **0.33** | 0.10 | Base |
| All Precision | 0.58 | **0.83** | LoRA |
| All FP/PR | 1.00 | **0.10** | LoRA |
| Hold-out Recall (6 defects) | **0.67** | 0.17 | Base |
| Hold-out `citedRecall` | **0.50** | 0.17 | Base |
| Hold-out FP/PR | 1.00 | **0.33** | LoRA |
| Valid JSON | 10/10 | 10/10 | Tie |
| Latency mean / p50 / p95 | 15.6 s / 15.3 s / 19.9 s | **7.5 s / 7.97 s / 9.15 s** | LoRA |

Runs: base `evaluation/runs/2026-12-10T16-56-26-262Z`; LoRA `evaluation/runs/2026-12-15T14-10-03-066Z`.

### Why the LoRA was not adopted

- The LoRA learned the strict JSON format and became conservative: it emitted only **6 findings across 10 PRs (0–1 per PR)**, with confidence 0.9, versus the training-set bias of `train-v3.jsonl` (112/198 rows contain a single finding, 56 two, 1 three, 29 empty). It matched 5/21 defects and cited 2/21.
- `eval_loss` improved monotonically on the synthetic holdout (`0.7152 → 0.5217 → 0.4800`) without transferring to factual defect recall on the golden PRs.
- Raising τ cannot recover missing findings; the calibrated threshold was `0.00` because recall is flat for τ in `[0.0, 0.9]` and all findings carry confidence 0.9.
- Known retrieval ceiling: `OWASP-LLM-03.md` is outside the top-5 `fused` context for PR-005, so PR-005-D2 cannot be cited by any reviewer under the frozen retriever.
- Decision D-40 therefore keeps **4B base + router 9B** in deployment. Improving the LoRA requires rebalancing the dataset toward multi-finding rows and re-measuring, not a learning-rate sweep or longer training.

## Intended use and limitations

- **Intended use:** offline, local review assistance on synthetic/curated TypeScript/JavaScript diffs inside the DevSecOps Local architecture (`127.0.0.1`-only services); reproducible research artifact for the LoRA pillar of the final project.
- **Not for:** autonomous merging, blocking security decisions without human review, production code security guarantees, or secret handling. The scanner/redactor and untrusted-data wrappers remain mandatory around model inputs.
- **Limitations:** evaluated on only 10 synthetic golden PRs and 21 defects; recall is low on this LoRA (0.24 all / 0.17 hold-out); dataset is synthetic and biased toward single-finding completions; frozen contract limits transfer to other languages/repos; `PR-005-D2` is retrieval-limited; no claim of general security detection performance.
- **Licensing:** base model and this artifact follow Apache-2.0 (`Qwen/Qwen3-4B-Instruct`).
