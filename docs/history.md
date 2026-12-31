# History

This page holds dated history moved out of the README and SECURITY.md of turva-mcp. The current state is in the [README](../README.md) and in [SECURITY.md](../SECURITY.md).

## Closed advisories

A low-severity advisory published on 2026-12-22, GHSA-fchq-xxfc-3c5m, covers the
transitive package `hono` 4.13.18, which `@modelcontextprotocol/sdk` 1.32.2 pulls
in. It reports that Hono's AWS Lambda adapter built the request URL from an
unchecked `Host` header. CI fails only on a moderate or higher advisory, so it
stayed green. The lockfile moved to `hono` 4.13.28 on 2026-12-23, inside the
range that the SDK declares. The source map of the Worker bundle lists no file
from `hono`, and the built `index.js` was byte-identical before and after the
change.

An `overrides` entry forced `ws` to `^8.23.0` from 2026-12-02. It cleared
GHSA-37g9-w4hg-h9qr in `ws` 8.21.0, which `miniflare` pulls in through wrangler.
In the 8.x line the advisory covers 8.0.0 to 8.22.2. `ws` was in the
development tree only.
Wrangler 4.171.1 brought in `miniflare` 5.20261203.0-beta, which declares `ws`
at exactly 8.23.1, so the entry was removed on 2026-12-07.

A critical advisory source in one transitive package stopped the dependency
audit on 2026-12-01. `cross-spawn` 7.0.6, which
`@modelcontextprotocol/client` 2.4.0 and `@modelcontextprotocol/sdk` 1.32.2 pull
in, carried GHSA-ghv9-86vm-4v8m, a command injection on Windows. The lockfile
now holds `cross-spawn` 7.1.2, inside the `^7.0.5` range both packages declare;
only `package-lock.json` changed.

A moderate advisory source in one transitive package stopped the dependency
audit before a push on 2026-11-13. `hono` 4.13.12, which
`@modelcontextprotocol/sdk` 1.32.2 pulls in, carried GHSA-4m76-xfj5-7975,
GHSA-h7mg-cq63-vhpq, GHSA-46wx-v44x-9hh2 and GHSA-4h7h-rv7c-7m2v, rated
moderate, and GHSA-3gg2-335m-rxc6, rated low, all fixed in 4.13.16. They are
in `mount()`, the RegExpRouter, `csrf()`, `validator('form')` and the `css`
helper. `npm update hono --package-lock-only` moved it to 4.13.18, inside
the range that the SDK declares. The source map of the Worker bundle lists no
file from `hono`, and the built `index.js` was byte-identical before and
after the change.

A moderate advisory source in one transitive package stopped the dependency
audit before a push on 2026-11-12. `@hono/node-server` 2.1.5, which
`@modelcontextprotocol/sdk` 1.32.2 pulls in, carried GHSA-qv5m-9pm6-hqp3 and
GHSA-jpvv-r467-5p4w. In the first, a connection reset during an asynchronous
WebSocket upgrade crashes the process. In the second, a backslash in the
request path is read as a path separator. `npm update @hono/node-server
--package-lock-only` moved the adapter to 2.1.8, inside the range that the
`overrides` entry in `package.json` declares. The built `index.js` was
byte-identical before and after the change.

The development tree held one open advisory source on 2026-10-24. `undici`
7.29.1, which `miniflare` 5.20261019.2-beta pins exactly and wrangler 4.152.0
pulls in, carried GHSA-4qv8-2p9j-2685, GHSA-f72v-6w45-q472 and
GHSA-xjj6-f33q-929c, fixed in 7.30.1; `npm audit` listed `miniflare` and
`wrangler` as well because of it. An `overrides` entry in `package.json`
forced `undici` to `^7.30.1` from 2026-10-25, while wrangler 4.152.0 was the
newest release and carried that pin. wrangler 4.153.0 brought in `miniflare`
5.20261023.0-beta on 2026-10-26, which pins `undici` at exactly 7.30.1, and
the override came out the same day. wrangler is the local build and deploy
tool and is not part of the Worker.

Two advisory sources in the runtime tree were open on 2026-10-24 and stopped
the dependency audit before a push. `body-parser` 2.3.0, which `express` 5.2.1
pulls in through `@modelcontextprotocol/sdk`, carried GHSA-27r3-jxmh-p828,
rated high: a denial of service through trailing bytes after a compressed
request body. `fast-uri` 3.1.8, which `ajv` 8.20.0 pulls in through the same
SDK, carried GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr and
GHSA-333x-w4r6-6crp, rated moderate. `npm update body-parser fast-uri
--package-lock-only` moved them to 2.4.0 and 3.1.9, the first patched
versions, inside the ranges `express` and `ajv` declare, and moved `qs` to
6.16.1, which `body-parser` 2.4.0 requires. The source-map reading below lists
no file from the SDK or `express`.

A moderate advisory in one transitive package was open from 2026-10-22 to
2026-10-23 and failed that CI step on the main branch. `ip-address` 10.7.2,
which `express-rate-limit` 8.7.0 pulls in, carried advisory
GHSA-rxp7-6hxx-x8q5, also numbered CVE-2026-111997. In it, `Address6` matches
a zone identifier in quadratic time before it applies its length limit. The
lockfile now holds `ip-address` 10.7.4, the first patched version, inside the
range `express-rate-limit` declares. The Worker bundle contains neither
`ip-address` nor `express-rate-limit`.

Before the changes below, three advisories were open on 2026-10-06, two of
them in the runtime tree. GHSA-6qxp-vccf-f47h, rated high, concerns the OAuth
client in `@modelcontextprotocol/sdk` before 1.31.0 and
`@modelcontextprotocol/client` before 2.2.0, which could send credentials to
an authorization server chosen by the MCP server. GHSA-jqcg-44mw-7w3h, rated
critical, is IP spoofing through an IPv4-mapped IPv6 trust subnet in
`proxy-addr` before 2.0.8, which the SDK reaches through `express`. The third,
GHSA-wq5f-xc86-pv6w, rated high, is in the librsvg that `sharp` 0.35.4 bundles.
It sat in the development tree, because `miniflare`, which wrangler 4.148.0
pulled in, pinned `sharp` at exactly 0.35.4.

`agents` 0.24.0 declares the SDK at exactly 1.30.0 and the client at exactly
2.0.0 as required peer dependencies, and so does 0.26.0, the newest `agents`
on that day. The fix `npm audit` offered was a downgrade to `agents` 0.20.0,
and it was not taken. `package.json` instead pinned the SDK at 1.32.1 and the
client at 2.3.1, and two `overrides` entries, `"$@modelcontextprotocol/sdk"`
and `"$@modelcontextprotocol/client"`, pointed at those direct dependencies,
which replaced the exact peer pins. `@modelcontextprotocol/server` stayed at
2.0.0 on that day, since GHSA-6qxp-vccf-f47h does not list it.
`npm audit fix` moved `proxy-addr` to 2.0.8 inside the range `express`
declares. A third new
`overrides` entry forced `sharp` to `^0.35.5`, and `allowScripts` kept a key
for both 0.35.4, the version miniflare declared, and 0.35.5, the version
installed. Each override comes out when the package that pins the old version
moves past it. The `sharp` override came out on 2026-10-09, together with the
`allowScripts` key for 0.35.4: wrangler 4.149.0 pulls in `miniflare`
5.20261006.1-alpha, which pins `sharp` at exactly 0.35.5.
With `agents` 0.28.1 the SDK and client overrides came out on 2026-10-19.
That version declares the SDK at exactly 1.32.1, the client at exactly 2.3.1
and `@modelcontextprotocol/server` at exactly 2.3.1. The direct dependencies
already sit at the SDK and client versions, so `npm install` without the two
entries resolved every package to the same version as with them. Only the
server moved, from 2.0.0 to 2.3.1, because `agents` pinned it.

None of the three reached production. The source map of a build of this
repository listed files from `@modelcontextprotocol/server` and its two core
packages, `agents`, `zod`, `@cfworker/json-schema` and `content-type`. It
listed none from the SDK, the client, `express`, `proxy-addr` or the Node
adapter `@hono/node-server`, and the built `index.js` was byte-identical
before and after the change. The Worker contains no MCP client, so the OAuth
flow of the first advisory has nothing to run in.

`agents` 0.32.0 declares the SDK at exactly 1.32.2 and both the client and the
server at exactly 2.4.0 as peer dependencies, so all three direct dependencies
moved with it on 2026-11-02. The same release adds `@opentelemetry/api` to the
runtime tree and takes `esbuild` out of it, which leaves `esbuild` in the
development tree only.
At that time the source map of a build listed no file from the SDK, the client
or `@opentelemetry/api`.

`agents` 0.38.0 accepts the client and the server in the range `^2.4.0` and
still declares the SDK at exactly 1.32.2. On 2026-12-27 `agents` moved to
0.38.1, and the client and the server moved to 2.6.0 in a change of their own
after it. Since 2.5.0 both of them depend on `@opentelemetry/api` at `~1.9.0`,
so the lockfile holds a copy of 1.9.1 for each of them beside the 1.10.0 that
`agents` resolves to. The server's copy is in the built Worker. The two new
versions alone took the Worker from 828,72 KiB to 931,97 KiB, and 66 KiB of the
growth is that copy. Telemetry is off by default in the server package, and
this repository does not turn it on. The source map of a build still lists no
file from the SDK or the client.

An earlier run on 2026-10-01 cleared moderate advisories in two packages in
the dependency tree of the SDK. `hono` 4.13.5 had GHSA-hxh3-vqpv-xpqv, where
`hono/jsx` renders plain strings unescaped in boundary components.
`ip-address` 10.7.0, which `express-rate-limit` 8.7.0 pulls in, had
GHSA-j6r3-76f7-8jcv and GHSA-h3mg-xc3c-68pw. `npm audit fix` moved those two
transitive packages to `hono` 4.13.12 and `ip-address` 10.7.2, inside the
ranges their parents declare.

## From JavaScript to TypeScript

The last JavaScript files in this repository were the two test files. They moved to TypeScript on 20 October 2026, the day the site Worker was renamed, and `tsconfig.test.json` has type-checked them since then. The server source in `src/index.ts` was already TypeScript.
