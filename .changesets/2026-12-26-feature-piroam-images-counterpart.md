---
type: feature
issue: 12
---

`./pi-roam` incorpora la contraparte tipada de imágenes (AC5): `defineProviderImages({ apiId, config, fetchImpl? })` responde la implementación `ProviderImages` del worker (`/images/generations` y `/images/edits`, b64_json, tipo MIME sniffado de los bytes mágicos) y nunca lanza — sin clave, error de transporte o respuesta no-OK vuelven como `AssistantImages` con `stopReason: "error"`/`"aborted"`. El sobre de tamaños es inyectado (`ImageSizeConfig`: `providerName`, `rule`, `aspectRatioSizes`, `side`, `ratio`), con `injectableImageConfig` derivando la regla de los límites; `validateImageSize`, `imageSizeForAspectRatio` y `resolveImageSize` (size > aspectRatio > metadata.size) corren sobre esa config. En el borde core, `NAN_ASPECT_RATIO_SIZES` desaparece de `src/core/images.ts`: la tabla se instala en boot con `setAspectRatioSizes(sizes, rule?)` (`imageSizeConfig()` la lee) y el core no trae tabla por defecto. El kit de wire-up nombra el facet `images` (`<plugin>.images`).
