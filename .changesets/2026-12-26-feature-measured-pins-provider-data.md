---
type: feature
issue: 12
---

El pin medido de una fila concreta sale de `src/core/fetch-models.ts`: `MEASURED_PINS` desaparece y el techo medido lo declara el proveedor en su adaptador de catálogo (`CatalogAdapter.measuredPins`, ya declarado en `CatalogAccess`); `measuredPinFor(modelId)` responde el pin instalado o `undefined` cuando no hay adaptador, y `applyLiveCapabilities`/`withLiveCaps` siguen aplicándolo con la misma precedencia (configuración del usuario > pin medido > cable > snapshot). Los comentarios del core que nombraban modelos concretos pasan a describir la forma, de modo que `rg -n "MODEL_QUOTAS|deepseek|mimo" src/core` da 0 coincidencias (AC10).
