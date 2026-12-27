# Decisions — 08-core-completion

open-questions@1
id | date | type | question | blocks | search-receipt | options | route

## Ledger entries

- **D1** — 2026-12-25 · Q · owner — ¿Número de carpeta para el unit
  (`--from-issue 2`) tras los units 03/04 en fixes y 07 en features? —
  **"Decide for me"**: `08-core-completion` bajo `docs/features/`. Razón: los
  issues #14/#15 se registraron como fixes y #7 como feature 07 — el issue #2
  es un enhancement multi-frente (nuevos módulos, no un fix puntual), y el
  Features sigue la convención espejo de 07; el Next free # era 08. Sin
  desacuerdo en ningún doc; sin peso de contrato (numeración administrativa).
- **D2** — 2026-12-25 · Q · design — ¿Se inventa algún criterio de aceptación
  más allá del Criterio de cierre del issue? — **No**: AC1-AC4 son los cuatro
  criterios del issue (uno a uno), AC5 es el gate de repo obligatorio
  (`bun run check` + changeset, regla de AGENTS.md). Preguntas: none.
- **D3** — 2026-12-26 · Q · owner — El issue #2 quedó ampliado por comentarios
  del owner (2026-12-24): el criterio de cierre 3 pasa a **sin marca de ningún
  vendor** (`qdiv0|QDivZero|nan|NaN` con checklist B nombrado) y la Carencia 2
  de un adapter único a un framework de menú paramétrico
  (`core/menu-command.ts` + `pi/menu-command.ts`). El unit doc se abrió del
  cuerpo del issue, no de los comentarios, así que AC2/AC3 y su `ac-hash`
  quedaron por detrás del acuerdo. ¿Reparación de plan del unit 08, o unit de
  seguimiento? — **Reparación de plan**: se enmiendan AC2 y AC3 a la amplitud
  acordada, se re-sella el `ac-hash` y se añaden las fases de implementación
  (sweep `nan`/`NaN` + framework de menú) antes del cierre; el PR sigue
  llevando `Closes #2`. Razón: es el mismo issue y el mismo acuerdo del owner,
  no dos unidades.
- **D4** — 2026-12-26 · plan — ¿Qué es un "seam documentado" en el sweep de
  `nan`/`NaN` tras la ampliación? — **El mismo que el del sweep `qdiv0`**: el
  nombre del módulo de schema de config (`qdiv0-config.ts`, decisión del owner
  del plan), `profile.ts` y `index.ts` como doc, los ejemplos de perfil en
  comentarios (`nan-provider.json` como ejemplo de `settingsFile`), URLs de
  procedencia (`https://nan.builders/…`) que citan la medición de una
  constante, y los textos de un comando cuyo nombre ES el del provider
  (`/nan-debug`, `/nan-usage` — el nombre del comando lo declara el provider,
  no el core). Fuera de eso, toda marca `nan`/`NaN` en `src/core` es
  defecto: los textos y defaults salen de `activeProfile()`.
- **D5** — 2026-12-26 · review — Revisión de coherencia, ciclo 1 (intento 1 de
  3), cabeza revisada `d051063f`, cuatro pases context-clean (code, security,
  verify, perf; design/a11y/brand/seo saltados — librería/SDK sin superficie
  UI). Veredicto **REVIEW-FAIL**: 1 CRITICAL + 4 WARNING. Disposición de cada
  hallazgo (corrección en el siguiente leg; el revisor no toca código):
  - **RV-1 (CRITICAL, verify)** — AC2/P11 exigen `registerSettingsCommand`
    *routed over the framework*; sigue siendo un adapter propio
    (`rg -n "menu|defineMenu|runMenu" src/core/settings-command.ts` → 0). El
    framework de menú existe pero nada lo usa salvo su propio adapter y su
    suite. → **fix-now**: expresar la superficie de settings como un
    `MenuSpec` y registrarla con `registerMenuCommand`, conservando solo el
    adapter de persistencia al fichero de config; la suite existente de
    `test/settings-command.test.ts` debe seguir verde sin cambios.
  - **F-code-1 (WARNING, code)** — `fetch-models` documenta en el header la
    lectura del array `capabilities` (AC4) y `parseLiveRow` no la implementa:
    una fila con `capabilities:["embedding"]` se queda con `mode` undefined y
    nunca se clasifica no-chat por dentro de `NON_CHAT_MODEL_IDS`. La copia del
    paquete sí la deriva (`CAPABILITY_MODIFIERS`, `/home/agent/projects/
    pi-qdiv0-unlimited/src/fetch-models.ts:270-292`). → **fix-now**: portar la
    derivación `capabilities`→`mode` junto a `parseLiveRow` con test que la
    fije (`embedding` → no-chat; `completion` → chat).
  - **F-code-2 (WARNING, code)** — `DECIDER_PROVIDER_PRECEDENCE` es un `Proxy`
    vivo sobre el perfil; la propia decisión de leg 3 (`docs/LOGS.md`) rechazó
    el patrón Proxy vivo para esta clase de export por el contrato root-import,
    y `length`/`includes` a través del trap no están cubiertos por la suite
    (solo el spread). → **fix-now**: retirar el Proxy y consumir
    `deciderProviderPrecedence()` (ya usado en `decision-router.ts:262`), o
    declarar la excepción en el registro de decisiones.
  - **F-sec-1 (WARNING, security)** — la persistencia del menú escribe en el
    primer candidato existente que encuentra subiendo el árbol hasta `/` con
    `mkdirSync(..., {recursive:true})` + `writeFileSync` sin comprobación de
    contención ni de symlink; un fichero plantado o enlazado por encima del
    workspace (p. ej. `$HOME/demo-menu.json`) redirige la escritura fuera del
    workspace/agent-dir. → **fix-now**: rechazar candidatos fuera de
    `workspaceRoot`/`agentDir` (contención por realpath) y `lstatSync`
    rechazando symlinks antes de escribir, con test que lo fije.
  - **F-perf-1 (WARNING, perf)** — el remedio de poda de media del último
    recurso re-serializa el payload completo (`JSON.stringify` +
    `Buffer.byteLength` vía `measurePayloadBytes`) una vez por cada mensaje
    podado — O(n²) sobre un payload de varios MB — y descarta la medición ya
    computada; además el objeto podado no se siembra en el `WeakMap` de
    `payload-bytes.ts` (invariante de dedup roto). → **fix-now**: medir una vez
    y restar los bytes de la parte de imagen reemplazada, sembrar
    `storeSharedMeasurement(working, workingBytes)` tras podar y eliminar la
    re-medida redundante.
  - **S-code-4 (SUGGESTION, code)** — `src/core/text.ts` es código muerto
    (`providerNameArticle`/`providerName` sin consumidor en `src/` ni `test/`,
    no exportado por `src/core/index.ts`). → **fix-now**: borrar el módulo o
    exportarlo y consumirlo donde haga falta el artículo del nombre.
    **G-code-5** (comentario de doc duplicado en `configFileName()`,
    `qdiv0-config.ts:71-72`) → **fix-now** junto con lo anterior.
  - **S-verify-2 (SUGGESTION, verify)** — el texto de AC2 nombra
    `{value,label,description,apply}` y el entregado añade `accepts`/`show` y
    el fichero `<command>-menu.json`; superset, frase desactualizada. →
    **dejar** (no se toca AC — el ac-hash es del owner; se anota en el log).
  - **S-verify-3 (SUGGESTION, verify)** — `src/core/index.ts:87` «proven on
    qdiv0» es prosa dentro del seam permitido (`index.ts` como doc, D4);
    dispersión contada 26 hits vs 22 anotados (los 4 extra: 1 `index.ts` + 3
    `Number.NaN`/`isNaN` reales). → **dejar** (seam documentado, D4).
  - **S-sec-2 (SUGGESTION, security)** — sin cambios de dependencias en la
    rama, sin fila de advisory. → **nada**.
  Los cinco fix-now y los dos de código mueren en el mismo leg de corrección;
  la revisión correctora (intento 2 de 3) se hace sobre el resultado.

- **D6** — 2026-12-26 · correction (leg 7) — Cómo se cerró cada fix-now de D5
  y qué se decidió dentro del leg:
  - **RV-1** — `settings-command.ts` ya no tiene tabla, completions, línea de
    uso ni persistencia propias: declara un `MenuSpec` (opciones
    `{value,label,description,accepts,apply,show}`) y el handler llama a
    `runMenu`; los completions salen de `menuCompletions`. El consumidor
    inyecta `store: MenuStore` en el spec para conservar su persistencia
    (aquí, el config del perfil `platform`/`admission` con
    read-modify-write). `test/settings-command.test.ts` sigue verde sin
    cambios.
  - **F-code-1** — `modeFromCapabilities` junto a `parseLiveRow`:
    `completion` → `chat`; si no, la primera capacidad no-modificadora
    (`embedding`, `rerank`, `audio_transcription`, `decision`, …);
    `tools`/`vision` decoran. `mode` explícito de la fila gana.
  - **F-code-2** — el `Proxy` vivo de `DECIDER_PROVIDER_PRECEDENCE` se queda,
    con **excepción declarada**: la suite `router-identity` fija «answers per
    read» y el contrato del provider (cambio de perfil en runtime) la exige;
    `deciderProviderPrecedence()` sigue siendo la lectura viva que consumen
    los routers. La alternativa (snapshot congelado en la carga) rompía la
    suite existente y el root-import (leer `activeProfile()` al evaluar el
    módulo revienta sin perfil activo).
  - **F-sec-1** — resolución contenida: el workspace root es el único destino
    de escritura (el agent dir queda como fallback de lectura), `lstatSync`
    rechaza symlinks y `realpathSync` exige que el fichero real caiga dentro
    del root; nada por encima del workspace se busca. Aplicado al store del
    framework y al resolver del config de settings.
  - **F-perf-1** — `pruneOldestUserMedia` mide una vez y resta el delta
    serializado de cada parte reemplazada (sin `JSON.stringify` del payload
    por mensaje podado) y siembra `storeSharedMeasurement(working,
    workingBytes)`; el guard lee `readSharedMeasurement` antes de medir.
  - **S-code-4 / G-code-5** — `src/core/text.ts` borrado (código muerto, sin
    consumidor ni export) y el comentario duplicado de `configFileName()`
    eliminado.
  - Suite RED-first de las correcciones: `test/core-completion-corrections.test.ts`
    (commits a57e7949 RED → corrección).

- **D7** — 2026-12-26 · review (leg 8) — Revisión de coherencia, ciclo 2
  (intento 2 de max 3), cabeza revisada `5ecb88ac`, foco en las seis
  correcciones de D5 más las filas de AC2/AC3 enmendadas. Cuatro pases
  context-clean (code, security, verify, perf; design/a11y/brand/seo saltados —
  librería/SDK sin superficie UI). Veredicto **REVIEW-PASS**. Los seis hallazgos
  de D5 quedan refutados contra los bytes: RV-1 (`runMenu`/`menuCompletions` en
  el handler de settings), F-code-1 (`modeFromCapabilities` lee
  `record.capabilities`), F-sec-1 (workspace root + `lstatSync` + `realpath`),
  F-perf-1 (delta por parte, `storeSharedMeasurement` sembrado), F-code-2
  (excepción declarada en D6 con la suite que la fija), S-code-4/G-code-5
  (bytes borrados). AC3: 26 hits, todos seam D4. AC5: 214 pass / 0 fail,
  typecheck 160 ficheros, `bun run build` 8 entry points, un único fragmento
  del unit. AC-hash `44d51cff…` sin cambios. Residuos observados y dispuestos
  (ninguno bloquea un AC):
  - **R7-a (SUGGESTION, code)** — `writeSetting` y `buildSettingsMessage`
    reconstruyen `settingsMenu()` para leer opciones; `settingsStore.read`
    también. Es legibilidad, no coste: `settingsMenu()` es un objeto literal de
    seis opciones por invocación de slash command. → **dejar** (se anota).
  - **R7-b (SUGGESTION, security)** — F-sec-1 cubre el fichero symlink y la
    ruta real fuera del root, pero no re-valida el destino después de
    `mkdirSync(..., {recursive:true})` (TOCTOU de directorio si un tercero
    cambia el árbol entre la comprobación y el `writeFileSync`). El vector no es
    el de D5 (un fichero plantado por encima del workspace o un symlink al
    fichero) y requiere un adversario concurrente con acceso al mismo workspace;
    anotado como límite, no como fix-now. → **dejar** (documentado).
  - **R7-c (SUGGESTION, verify)** — la suite de correcciones fija el seed del
    `WeakMap` en el camino de poda (`pruneOldestUserMedia` y su lectura
    posterior) y no ejecuta el guard completo (`withRequestSizeGuard` con
    `pruneUserMedia: true`); el smoke de integración del revisor (handler
    `registerSettingsCommand` → fichero) sí pasa. → **dejar** (la evidencia de
    AC2/AC4/AC5 la sostienen las suites existentes; el guard está cubierto por
    `test/defense-chain.test.ts`).
  Con este ciclo la puerta de revisión queda satisfecha dentro del presupuesto
  (2 de 3 intentos). La corrección de R7-b, si se hace, abre revisión nueva y
  solo por un cambio material del resultado revisado.

- **D8** — 2026-12-26 · correction (leg 8) — El diff de la rama contra
  `origin/main` añadía DOS fragmentos de changeset: el del unit
  (`2026-12-25-feature-core-completion.md`) y `2026-12-25-feature-dce42a5d.md`
  (issue #21, «paridad con pi 1.12.0»), que se colaron en 03eadd75 desde la
  sesión paralela que trabaja en este mismo checkout. Evidencia de que es
  ajeno: `package.json` sigue en 1.11.0 en la rama y en `origin/main`, no hay
  rama de issue #21, y `git log main -- .changesets/2026-12-25-feature-dce42a5d.md`
  vacío. → **drop** en caef393a: `git diff --name-status origin/main...HEAD --
  .changesets/` queda en `A .changesets/2026-12-25-feature-core-completion.md`
  y la regla de AGENTS.md («every PR that changes the released surface leaves
  exactly ONE changeset fragment») se cumple. Coste: el conjunto de ficheros
  del PR cambia después del intento 2 (REVIEW-PASS), así que el resultado
  revisado es materialmente otro → la re-revisión es el **intento 3 de 3** y
  la hace un contexto fresco (leg 9), focalizada en este único fichero
  borrado, y luego el ladder P14. Sin cambio en `src/`, `test/` ni en el
  artefacto de aceptación (`ac-hash` 44d51cff… sin cambios).

- **D9** — 2026-12-26 · review (leg 9) — Revisión de coherencia, ciclo 3
  (intento 3 de 3, presupuesto agotado), contexto fresco, cabeza `f89f1188`
  (corrección D8 en `caef393a`). Alcance: solo el borrado del fragmento ajeno
  `.changesets/2026-12-25-feature-dce42a5d.md` más el registro del unit doc;
  `src/` y `test/` sin cambios desde 5ecb88ac. Evidencia: fragmento ausente en
  HEAD (`git cat-file -e` → 128), `git log origin/main --` el fichero → vacío,
  `package.json` 1.11.0 en rama y en `origin/main`, ningún byte de `src/` ni
  `test/` nombra el fragmento (`rg -ln "dce42a5d" src test` → vacío), el delta
  5ecb88ac..f89f1188 es solo el unit doc y las decisiones; la rama añade
  exactamente un fragmento
  (`git diff --name-status origin/main...HEAD -- .changesets/` →
  `A .changesets/2026-12-25-feature-core-completion.md`). Gate en la cabeza
  revisada: `bun run check` 214 pass / 0 fail (21 ficheros), typecheck limpio
  (160 ficheros), sección de aceptación re-derivada con `sectionText` →
  `sha256` 44d51cff… sin cambios, `relay check` PASS. Los hallazgos y residuos
  anteriores (D5/D6/D7) no se reabren: sus decisiones soportadas siguen en pie
  y el borrado no introduce ninguno nuevo. → **REVIEW-PASS** (3 de 3, puerta
  satisfecha). Siguiente: ladder P14.
