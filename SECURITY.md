# Security policy

## Supported versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |
| < 1.0   | :x:                |

## Open advisories

None in the runtime tree. Checked 2027-01-01: `npm audit --omit=dev` reported 0
vulnerabilities, and `npm audit` over the whole tree reported 0 too. Until 2026-12-31
the lockfile held `ws` 8.23.1, which `miniflare` pulls in through wrangler. Four
advisories cover that version: GHSA-rx28-c24h-x234 and GHSA-w7p6-25gg-jppr, fixed in
8.23.2, and GHSA-8862-65x6-997w and GHSA-25qv-j4h4-x525, fixed in 8.23.4. All four
are denial of service by a WebSocket peer: one fills the memory of the other side,
one crashes its process and two keep it busy. `ws` is in the development tree only.
`miniflare` 5.20261217.1 declares it at exactly 8.23.1, so an `overrides` entry in
`package.json` forces `ws` to `^8.23.4` and the lockfile resolves 8.23.4. The entry
comes out when `miniflare` itself declares 8.23.4 or later. CI runs
`npm audit --omit=dev --audit-level=moderate` on every push and pull request,
so a moderate or higher advisory in a runtime dependency fails the build.

Earlier advisories that are now closed are recorded with their dates in [docs/history.md](docs/history.md).

Before those, one advisory was a path traversal in the
`serve-static` part of `@hono/node-server`, and it arrived transitively:
`@modelcontextprotocol/sdk` depends on that Node HTTP adapter, and the SDK
version this repository pins, 1.32.2, declares `^1.19.9 || ^2.0.5`, so the
fixed 2.0.5 line is inside its range while the vulnerable 1.x line is still
permitted by it. Within that SDK two modules import the adapter, the
Node-side Streamable HTTP server transport and a Hono example, and this
Worker loads neither. It runs on workerd through the Cloudflare Agents SDK:
`agents/mcp/server` serves the endpoint with the web-standard server
transport of `@modelcontextprotocol/server`, and the source map of a
build of this repository contains neither `@modelcontextprotocol/sdk` nor
the adapter. The advisory never reached production.

It is cleared anyway, because this repository is public reference material
people read and fork. `package.json` carries an `overrides` entry forcing
`@hono/node-server` to `^2.1.6`, which resolves to a patched version and
takes `npm audit` to zero. The floor was `^2.0.5` until 2026-12-07, when it
moved to 2.1.6, the first release outside GHSA-qv5m-9pm6-hqp3 and
GHSA-jpvv-r467-5p4w, so the override no longer permits 2.0.5 to 2.1.5. The override is there for the lockfile alone, and
it stays until the SDK REQUIRES the 2.x adapter: as long as the SDK's own
range still permits 1.x, removing the override lets a known-vulnerable
version back into the lockfile of a public repository people fork.

*Corrected 2026-08-16. The `@hono/node-server` paragraph
placed the fixed 2.0.5 release beyond the range the SDK declares. That was true
of SDK 1.29.0 and is not true of 1.30.0, of 1.32.1 or of 1.32.2. The
closing sentence also read as if the override were already due to come out. Update 2026-11-05: 1.32.2 has been the
pinned release since 2026-11-02.*

*Corrected 2026-09-23. The `@hono/node-server` paragraph
miscounted the SDK modules that import the adapter, and it named the wrong
transport for the entry point of the Agents SDK. Its conclusion, that the
adapter never reached the deployed bundle, was right, and the reasons given
for it were not.*

## Reporting a vulnerability

If you discover a security vulnerability, please report it privately
by emailing **info@turva.dev**.

Send encrypted reports to erik@turva.dev. The OpenPGP key is at https://turva.dev/pgp-key.asc.

Please do not open a public issue for security reports.

You can expect an initial response within one business day, in writing, by
email. If the issue is
confirmed, a fix will be prioritized and you'll be kept informed of progress.
