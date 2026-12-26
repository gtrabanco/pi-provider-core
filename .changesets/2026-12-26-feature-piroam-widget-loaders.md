---
type: feature
issue: 12
---

`./pi-roam` incorpora los loaders por tipo del widget de ficheros inline (AC9b) en `src/pi-roam/load.ts`: `loadWidgetFile` lee un artefacto a través del contrato `Files` (info → download → fetch) y devuelve lo que un renderer puede dibujar — la URL de objeto que alimenta `<audio>`/`<video>`/`<img>`, el nombre de fichero y el alt, y el tamaño natural de una imagen (`decode` inyectable). El tope de 25 MiB (`MAX_WIDGET_BYTES`) se comprueba contra `files.info` antes de cualquier descarga, y un fichero por encima responde el veredicto `oversized` (`isOversizedWidgetFile`), nunca `undefined`: un artefacto sobredimensionado no desaparece en silencio. Cada URL de objeto se revoca exactamente una vez — al abortar (señal ya abortada: no se llama siquiera a `info`), cuando la imagen no decodifica, y en manos del renderer que la posee — y un directorio, un download rechazado o una respuesta no ok no dejan URL atrás. El módulo es agnóstico al host: la interfaz `Files` entra estructural, cada global (URL, fetch, decode) es inyectable y evaluarlo no resuelve ningún especificador `@earendil-works/*` (`test/widget-loads.test.ts`, 14 pines).
