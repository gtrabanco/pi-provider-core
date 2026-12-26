---
type: feature
issue: 12
---

`./pi-roam` incorpora la maquinaria del facet de servidor (AC3): `defineRoamServerFacet(definition, contract, host)` responde el facet `<plugin>.server` con la forma declarativa que `thingServer` sirve (los valores por thing del contrato, `policy: { restrict: {} }` e `implement`/`making`) y rechaza un contrato ajeno; `connectionPatchGuard` exige `https://` y una api conocida; `authorizeRequest` lee la clave de Secrets dentro de la llamada y pone los bytes a cero; `providerInfo` / `modelsRefreshedAtOf` / `hasCredentialKey` responden los miembros del contrato desde la identidad y el estado de sesión; `sortedModelRows` + `modelRowsConstant` construyen las filas del catálogo declarado (por nombre y luego id, cada modelo una vez, `moreAfter: false`). Nada de proveedor en el módulo: importarlo no resuelve `@earendil-works/*` al evaluarse.
