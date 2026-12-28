---
type: fix
issue: 15
---

El contrato de registro del catálogo queda en una sola vía: instalar el acceso con `setCatalogAccess` satisface por sí solo todos los passthroughs del registro (`isDedicatedModelId`, `responsesTwinBaseId`, `chatCompletionsToolPolicyFor`) resolviendo adaptador → acceso, mientras `setCatalogAdapter` conserva su precedencia y los dos hooks de limpieza siguen siendo independientes. `CatalogMeta.fetchedAt` acepta `null` como "sin fecha" y el bloque `catalog` del informe de debug lo renderiza honestamente en lugar de obligar a un centinela. `nonChatModelIds` declara la forma de registro que `NON_CHAT_MODEL_IDS()` consume, cerrando la clasificación silenciosa de modelos no-chat.
