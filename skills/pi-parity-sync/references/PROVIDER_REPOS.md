# Provider repos (the adoption report audience)

The core's parity pass reports here after every core release. Add a repo to
this table the moment the family grows; the skill reads it, so a new row is
the only change needed.

| repo                               | host surface    | notes                                                       |
| :--------------------------------- | :-------------- | :---------------------------------------------------------- |
| `gtrabanco/pi-nan-provider`        | pi coding-agent | the founding provider; strictest consumer of the chain      |
| `gtrabanco/pi-qdiv0-unlimited`     | pi coding-agent | qdiv0/auto router, platform tools, classifier catalog       |
| `gtrabanco/pi-roam-nan-harness`    | pi-roam         | the pi-roam consumer of the chain (worker-side composition) |
| `gtrabanco/pi-roam-qdiv0-provider` | pi-roam         | planned; same worker composition as the nan roam provider   |

When adding a repo: one row, host surface, and what it consumes from the core.
The parity-sync skill iterates this table; nothing else needs updating.

Every repo's report is generated from [ISSUE_TEMPLATE.md](ISSUE_TEMPLATE.md).
