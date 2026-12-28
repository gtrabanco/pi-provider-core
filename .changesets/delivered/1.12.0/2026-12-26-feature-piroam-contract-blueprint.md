---
type: feature
issue: 12
---

`./pi-roam` gana el blueprint del contrato de kind de modelo (AC2): `defineModelProviderContract(identity)` responde la declaración que `plugin().thing(kindLabel, declaration)` toma (state `baseUrl`/`api`/`authHeader`/`usage`, métodos `setConnection`/`refreshUsage`/`transcribe`/`speak`) y los valores por thing que sirve el facet de servidor (`credential`, `connection`, `api`, `promptCache`, `usage`, `refresh`), con la identidad del proveedor (`providerId`, `providerName`, `kindLabel`) como único dato de proveedor; `connectionPatch()` y `usageSnapshotSchema()` construyen en la gramática `obj/str/oneOf` de pi-roam el parche de conexión y el snapshot de uso (status, ventana, totales, créditos, por-modelo, por-día). La gramática se resuelve dentro de la función, así que importar el blueprint en un árbol sin host no resuelve `@earendil-works/*` al evaluarse.
