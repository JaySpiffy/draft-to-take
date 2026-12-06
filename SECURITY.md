# Security Policy

Draft to Take is a local-first creative tool. It is designed for a trusted machine or trusted home network, not for public internet hosting.

## Supported Security Posture

- Run through Docker Compose.
- Keep frontend/backend ports behind your local firewall.
- Do not expose the app to untrusted users without adding authentication and reverse-proxy hardening.
- Do not commit private speaker clips, generated dialogue, generated SFX/music, local projects, model weights, `.env` files, API keys, or Hugging Face tokens.

## Reporting Security Issues

If you find a security issue, please open a GitHub issue only if it does not include secrets, private audio, or exploit details that would put users at immediate risk.

For sensitive reports, contact the maintainer privately first and include:

- The affected version or commit.
- The Docker/runtime mode used.
- Minimal reproduction steps.
- Whether private local files, generated audio, tokens, or model data could be exposed.

## Current Known Boundaries

- The app has no built-in user authentication.
- LAN use should be limited to trusted devices.
- Hosted OpenAI-compatible LLM URLs are user-configurable and should only be changed by trusted local users.
- See `docs/product/SECURITY_BEST_PRACTICES_REPORT.md` for the latest local audit notes.
