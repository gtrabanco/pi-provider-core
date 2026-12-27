# Decisions — 07-senales-opcionales

open-questions@1
id | date | type | question | blocks | search-receipt | options | route

## Ledger entries

- **D1** — 2026-12-25 · Q · owner — ¿Cómo debe comportarse un provider que
  aún no ha medido las señales? — **Resuelta en dominio**: forge issue #7
  comment 8043183659 (owner gtrabanco, 2026-12-25) responde con el contrato
  completo: señales opcionales, desactivación por señal, `0/undefined →
Infinity`, marker no inventado, cadena vacía rechazada en `activateProfile`,
  constantes vendor fuera del core, contrato documentado en profile.ts.
  Resolución registrada en el pre-spec (questions: none) y en SPEC.md
  (Specs S5). No re-preguntar.
- **D2** — 2026-12-25 · Q · owner — ¿El caso de usar `0` como "sin medir"
  contradice el uso actual de `0` en algún consumidor? — **Resuelta por
  inspección**: ningún consumidor en src/ o test/ importa un perfil con
  `coldCacheCeilingTokens: 0` (solo llenan 200_000, el dato nan); el
  comentario de profile.ts:70 es la única fuente de la lectura "0 = usar
  default". El owner confirma en el mismo comentario que `0` se interpreta
  como sin medir (`→ Infinity`). Cerrada.
- **D3** — 2026-12-25 · Q · design — ¿Evictar también
  `LITELLM_GENERIC_BAD_REQUEST` y `NAN_TRUNCATION_MARKER` o solo el ceiling
  dirigido verbatim por el owner? — **"Decide for me"**: evictar las tres.
  Razón: la regla de modularidad #12 es de alcance general ("No se mete nada
  de ningún vendor") y el comentario del owner generaliza el principio
  ("el core no lleva valores vendor por defecto"); el 200k se dirige
  explícitamente, y los otros dos son el mismo dato vendor bajo la misma
  regla; el AC6 los agrupa. El changeset registra la eliminación de las tres
  exportaciones (breaking para consumidores externos que las importaran).
- **D4** — 2026-12-25 · Q · owner — ¿relay legs o inline para las fases del
  unit? — **Resuelta por el owner en chat**: "relay legs". Paquete
  bootstrappeado con `State: Active`, y la leg 1 (P1) se despacha como acción
  final del turno vía `agentic_workflow_dispatch_relay`.
