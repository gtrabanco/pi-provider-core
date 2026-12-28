---
type: feature
issue: 25
---

CI de tests a demanda: `.github/workflows/tests.yml` ejecuta el gate completo (`bun run check` — suite + coverage gate + typecheck — y `bun run tools/doc-sweeps.ts`) sólo cuando se pide, nunca en cada push: dispara con la etiqueta `ci:full` en el PR o con `workflow_dispatch` y su input `pr`, con concurrencia por PR y `cancel-in-progress: true` para que un refresco cancele la ejecución en vuelo. El push nuevo no re-dispara el workflow (el contrato de refresco y el comportamiento ante push nuevo están documentados en el propio fichero). El hook `pre-push` selectivo sigue siendo el bucle local rápido; este workflow es la garantía requerida para el merge.
