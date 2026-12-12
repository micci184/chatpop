# Security policy

chatpop handles anonymous conversations between strangers, so we take reports seriously and handle them privately.
日本語での報告も歓迎します。

## Reporting a vulnerability

**Report privately. Never put vulnerability details in a public issue, pull request, discussion, commit or comment.**

Use GitHub Private Vulnerability Reporting: open the repository's **Security** tab and choose
**Report a vulnerability**. Only you and the maintainers can read the report.

**If there is no "Report a vulnerability" button**, private reporting is not open yet. The operator enables it before
the project or any chatpop service is made public (a pre-publication gate). Until then, keep the finding to yourself
and check back later. Do not open an issue, pull request or discussion about it, not even one without details, and do
not post it anywhere else in public. There is no other channel.

Include what you can: the affected file or endpoint, the impact, the steps or a proof of concept, and the commit you
tested. Please keep the details private until a fix is released and the maintainers agree to disclosure.

## Scope

In scope: the code and configuration in this repository (the Worker, the Durable Object, the SPA, the deployment
workflow and configuration checks, the Agent Skills).

Out of scope:

- Instances of chatpop or forks run by other people. Each operator is responsible for their own deployment; report to
  them.
- Cloudflare's platform itself (report to Cloudflare), and findings that need a compromised Cloudflare account or a
  compromised device.
- What the project deliberately does not promise: absolute anonymity, end-to-end encryption, or blocking that
  survives a new anonymous session (see [README.md](README.md#what-chatpop-does-not-promise)).

## Testing rules

- Test against your own local setup (`pnpm dev`, see [README.md](README.md#quick-start-local)), not against a
  deployment you do not operate.
- No denial-of-service or load testing against any deployment, no social engineering, no spam, and never access,
  keep or share other people's conversations or data.

## What happens next

chatpop is a nonprofit project maintained by volunteers. Maintainers acknowledge reports and work on fixes on a
best-effort basis, without a guaranteed response time. A fix is published with a neutral description that does not
explain how to exploit the old behaviour, and credit is given if you want it.

## Supported versions

There is no release yet. Fixes go to the `main` branch; once releases exist, only the latest release is supported.

## For maintainers and AI agents

The disclosure rules (nothing exploitable in public, private reporting, neutral wording of fixes, leaked secrets) are
the same as in the security-review skill: [.claude/skills/security-review/SKILL.md](.claude/skills/security-review/SKILL.md).
