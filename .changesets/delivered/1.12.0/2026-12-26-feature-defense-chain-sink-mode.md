---
type: feature
issue: 12
---

`composeDefenseChain` gana un modo de sinks explícito (AC4): `sinkMode: "agent-dir" | "none" | "own-sink"` con `sinks` inyectables. El valor por defecto (`agent-dir`) mantiene el comportamiento actual byte a byte; `none` no persiste nada (sin sidecar, sin directorio, sin resolver el host) para que un worker del lado servidor no vuelque ficheros en el agent dir; `own-sink` monta solo los sinks que el llamante entrega y nunca sustituye uno omitido por un fichero.
