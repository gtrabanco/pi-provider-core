---
type: fix
issue: 41
---

Dedicated-pass composition: `sanitizeOpenAICompatPayload({dedicated: true})` composes the dedicated deletions after a top-level strict patch (a payload carrying `store`, `stream_options`, `max_completion_tokens` or an empty `tools` array still loses reasoning controls, remote image URLs and an incompatible `response_format`) and the dedicated pass itself drops function `tools` + `tool_choice` (D-138-01 drop-tools contract).
