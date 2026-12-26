---
type: breaking
issue: 26
---

El paquete publicado pasa a dos bundles gemelos — `dist/` para la condición `node`/`import` y `dist-bun/` para `bun` — con los cuatro puntos de entrada (`./`, `./core`, `./pi`, `./pi-roam`) exponiendo exactamente los mismos nombres y una sola instancia de módulo compartida entre entradas; `bun run build` emite ambos targets y las declaraciones `.d.ts`.
