# Requisitos del Proyecto Final — Integrador

> Transcripción de los requisitos entregados en clase (2026-12-03).

## Objetivo y criterio clave

- **Enfoque:** resolver un problema real integrando de forma coherente **seis pilares obligatorios**.
- **Criterio de evaluación:** los seis componentes deben funcionar integrados en una **arquitectura real, justificable y verificable en vivo** sobre el **NVIDIA DGX Spark**.

## Los 6 pilares obligatorios

1. **01 · Infraestructura — LLM alojado en DGX Spark:** ejecución 100 % local en el NVIDIA DGX Spark (mediante `llama-server` u otro motor) para asegurar privacidad y control de latencia.
2. **02 · Multimodal — Modelo de visión útil:** integración de un modelo de visión o VLM con utilidad práctica en el flujo (análisis de imágenes, documentos, cámara o inspección).
3. **03 · Herramientas — Acceso vía servidor MCP:** conexión a herramientas externas mediante un servidor MCP para consultar sistemas, archivos o APIs con acciones verificables.
4. **04 · Memoria — Información crucial con RAG:** base de conocimiento indexada (memoria a largo plazo) orientada a recuperar datos críticos del dominio con precisión y sin inventar.
5. **05 · Fine-tuning — Ajuste fino con LoRA:** modelo especializado entrenado con LoRA para dominar el criterio, tono o formato propio del caso de uso.
6. **06 · Ciberseguridad — Seguridad para LLMs:** aplicación de técnicas del Top OWASP LLM, incluyendo defensa frente a *prompt injection*, mínimo privilegio, listas blancas en MCP, filtrado de salidas y auditoría.

## Preguntas de definición

Las preguntas de definición se resolverán al elegir la idea del proyecto; ver [README.md](../README.md).
