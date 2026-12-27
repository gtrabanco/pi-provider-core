---
type: feature
issue: 25
---

`package.json` declara `engines.node >=22.19.0` — la build publicada deja de ser importable en Node 22.18 o anterior. El README documenta el suelo de `./pi-roam` (`>=26.15.1`, la primera pi-roam con el runtime de plugin de proveedor y el estándar del widget de ficheros inline) junto al suelo de pi, y `test/public-surface.snapshot.json` fija la superficie pública que un test re-deriva: las listas ordenadas de nombres exportados por `./`, `./core`, `./pi` y `./pi-roam` (407 / 407 / 20 / 71 nombres), el punto de partida del api-delta de la unit 15. Un export eliminado, renombrado o añadido en silencio rompe el test en lugar de llegar a un paquete proveedor.
