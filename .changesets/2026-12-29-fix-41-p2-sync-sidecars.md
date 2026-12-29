---
type: fix
issue: 41
---

Sync sidecars + persisted settings key: `createHttpAttemptFileSink`, `createResponseRayFileSink`, `createCacheAnomalyFileSink` and `createAdmissionShadowFileSink` leave their JSONL row on disk before `record()` returns (a sync agent-dir resolver in `host-lazy.ts`, the #77 contract), and the GPU shell block persists under the profile's historical key (`nanGpuShellBlocked` on the nan profile, `gpuShellBlocked` generic) with the core reader honouring the vendor's raw writes.
