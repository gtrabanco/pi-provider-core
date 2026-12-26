---
type: feature
issue: 12
---

`./pi-roam` gana la maquinaria del facet de worker (AC4): `requestComposition(api, options)` monta la cadena de defensa compartida sobre una api de streaming con `sinkMode: "none"` (un worker de sesión no vuelca sidecars en el agent dir; las opciones de la cadena son del llamante y el modo de sinks lo fija la composición), y `workerHarnessPart` / `defineRoamWorkerFacet` convierten las declaraciones de worker de una definición (secciones de prompt, herramientas, la línea de namespace) en la parte que consume `thingHarness(self, Kind, part)` y en el facet input que el kit de wire-up nombra `<plugin>.worker`. Todo es paramétrico: el módulo no conoce proveedor alguno y no resuelve `@earendil-works/*` al evaluarse.
