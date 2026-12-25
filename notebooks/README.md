# Notebooks — Ejecución sin DGX Spark

Notebooks listos para correr el pipeline de entrenamiento, exportación GGUF y evaluación ligera en GPUs efímeras (Google Colab T4 gratuita, 15 GB VRAM) cuando no hay acceso al DGX Spark.

| Archivo | Propósito | Persistencia |
|---|---|---|
| [`colab-workflow.ipynb`](./colab-workflow.ipynb) | Dataset + LoRA (`1.5b-lora`) / QLoRA 4-bit (`4b-qlora`) + merge FP16 + GGUF `Q4_K_M` + evaluación ligera (`hybrid`) | Google Drive por defecto (`USE_GDRIVE=True`), Hugging Face Hub opcional (`PUSH_TO_HF=False`) |

## Notas rápidas

- **Precisión automática:** una T4 (Turing `sm_75`) no tiene BF16 nativo; el notebook detecta `compute capability` y usa `float16` en T4 o `bfloat16` en L4/A100/Blackwell.
- **Perfiles:** usa `1.5b-lora` ([`qwen2.5-coder-1.5b-review.yaml`](../training/recipes/qwen2.5-coder-1.5b-review.yaml)) para iterar rápido; usa `4b-qlora` ([`qwen3-4b-review-colab-t4.yaml`](../training/recipes/qwen3-4b-review-colab-t4.yaml)) cuando necesites el modelo 4B dentro de 15 GB VRAM.
- **Secretos:** nunca pegues tokens en celdas. Si activas `PUSH_TO_HF=True`, guarda `HF_TOKEN` en *Colab Secrets*.
- **Evaluación:** el modo `hybrid` levanta solo 2 servicios (`:8087` reviewer + `:8089` `bge-m3`). No reproduce por sí solo las cifras del contrato congelado (`fused` + router 9B + reranker) de [`MODEL_CARD.md`](../MODEL_CARD.md).
- **Rutas portables:** los scripts de `evaluation/scripts/` respetan `DEVSECOPS_ROOT` (por defecto la raíz del repo), por lo que funcionan igual en laptop, Colab o Spark.
