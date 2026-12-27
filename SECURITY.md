# Security policy

## Supported versions

Security fixes land on the latest published release line (`latest` dist-tag on
npm). Upgrade to the newest `x.y.z` of that line before reporting a defect.

## Reporting a vulnerability

Do not open a public issue for a vulnerability. Report it privately through
GitHub's vulnerability reporting on this repository:

<https://github.com/gtrabanco/pi-provider-core/security/advisories/new>

Include the affected version, the package entry point (`pi-provider-core`,
`pi-provider-core/core`, `pi-provider-core/pi`, or `pi-provider-core/pi-roam`),
a minimal reproduction, and the impact you observed. Do not include real API
keys, session tokens, or other secrets; redact them from payloads and logs.

Reports are reviewed privately. When a report is confirmed, a fix and a GitHub
security advisory are published for the affected release line.
