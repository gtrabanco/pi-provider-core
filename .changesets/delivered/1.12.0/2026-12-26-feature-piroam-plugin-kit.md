---
type: feature
issue: 12
---

El namespace `./pi-roam` gana el wire-up del plugin de proveedor (AC1): `defineRoamProviderPlugin(profile, definition)` valida la definición en el momento de cablear, activa el perfil y devuelve el kit — identidad `<plugin>.<short>`, los tres inputs de faceta (kind/server/worker) y la definición como superficie única de integración; `roamPluginMaker(name)` resuelve `plugin()` de pi-roam de forma perezosa para que importar `./pi-roam` no resuelva ningún peer.
