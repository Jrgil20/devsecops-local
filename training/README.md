# Training — LoRA review adapter (pillar 05)

Data preparation and the declarative recipe for the review LoRA. The adapter is fine-tuned on `Qwen/Qwen2.5-Coder-1.5B-Instruct`, merged and quantized to GGUF Q4_K_M for `llama-server` on port 8087.

Python 3 standard library only: no PyYAML, no torch, no `pip install`. Tests use `unittest`.

## Layout

| Path | Purpose |
|---|---|
| `validate_dataset.py` | Validates ChatML shape, the JSON review contract and duplicate prompts. |
| `split_dataset.py` | Deterministic 80/20 split by normalized user prompt (seed 42). |
| `recipes/qwen2.5-coder-1.5b-review.yaml` | Base model, LoRA shape, schedule and response template. |
| `tests/` | `unittest` suite for the files above. |

## Dataset format

ChatML JSONL: one object per line, exactly three messages in this order, all content non-empty.

| Role | Content |
|---|---|
| `system` | Reviewer instructions; never contains secrets. |
| `user` | The query plus the diff wrapped as untrusted data (`<untrusted_repository>`). |
| `assistant` | A JSON review object. |

```json
{"messages":[{"role":"system","content":"You review TypeScript diffs for layering and security."},{"role":"user","content":"<untrusted_repository>diff --git a/src/user.ts b/src/user.ts ...</untrusted_repository>"},{"role":"assistant","content":"{\"findings\":[{\"severity\":\"major\",\"title\":\"Domain imports infrastructure\",\"message\":\"src/domain/user.ts imports the database client.\",\"suggestion\":\"Move the client behind a port.\"}]}"}]}
```

Review contract:

- The assistant message must contain a JSON object with a `findings` array. A fenced ` ```json ` block is accepted.
- Every finding must declare `severity` in `blocker | major | minor | nit`.
- Duplicate user prompts are errors. Comparison ignores case and repeated whitespace.

## Commands

```bash
# 1. Validate before splitting; exit 1 lists every offending line.
python3 training/validate_dataset.py path/to/reviews.jsonl

# 2. Deterministic, prompt-disjoint 80/20 split (default seed 42).
python3 training/split_dataset.py \
  --input path/to/reviews.jsonl \
  --train-out /tmp/devsecops-training/train.jsonl \
  --holdout-out /tmp/devsecops-training/holdout.jsonl

# 3. Training vertical tests.
python3 -m unittest discover -s training/tests -v
```

`split_dataset.py` also accepts `--seed <int>`. It assigns whole prompt groups to the holdout, smallest first, until ~20% of rows are held out, so one prompt never straddles partitions. If the corpus is a single prompt group, all rows go to train and the holdout is empty. Generated splits never belong in the repository; write them under `/tmp` or another ignored path.

## Recipe

| Key | Value |
|---|---|
| `model_id` | `Qwen/Qwen2.5-Coder-1.5B-Instruct` |
| `r` / `lora_alpha` / `lora_dropout` | `16` / `32` / `0.05` |
| `target_modules` | `q_proj`, `k_proj`, `v_proj`, `o_proj`, `gate_proj`, `up_proj`, `down_proj` |
| `num_train_epochs` | `3` |
| `learning_rate` | `2e-4` |
| `batch_size` / `grad_accum_steps` | `2` / `4` (effective batch 8) |
| `max_seq_len` | `2048` |
| `max_time_minutes` | `15` |
| `response_template` | `<\|im_start\|>assistant\n` |
| `recommended_quant` | `Q4_K_M` |

`max_time_minutes` bounds one Spark window; the merged adapter is exported and quantized outside this vertical.
