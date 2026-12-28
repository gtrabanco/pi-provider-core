---
type: feature
issue: 12
---

`src/core/images.ts` deja de enviar la lista de modelos de imagen de un proveedor: `PROVIDER_IMAGE_MODELS` sale del core y la línea base se instala en el arranque con `setImageModels(definitions)` (misma regla que `setAspectRatioSizes` — el core no trae tabla propia), con `imageModels()` como lectura; `baselineImageModels(source)` mapea las definiciones instaladas a `ImageModel` de pi-ai, y sin instalación contesta una lista vacía en vez de heredar un catálogo ajeno. Los identificadores de modelo del proveedor que solo vivían en comentarios del core (`images.ts`, `fetch-models.ts`, `provider-factory.ts`) pasan a describir la forma, no la marca; `src/pi-roam/images.ts` deja de mencionar una tabla concreta en su comentario de cabecera.
