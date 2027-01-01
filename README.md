# turva-mcp

<p align="center">
  <a href="https://glama.ai/mcp/connectors/dev.turva/turva-mcp"><img src="https://glama.ai/mcp/connectors/dev.turva/turva-mcp/badges/score.svg" alt="turva-mcp on Glama"></a>
</p>

A public, read-only Model Context Protocol server for [turva.dev](https://turva.dev), written in TypeScript. It lets an AI client look up the site's published information, including contact details and dated measurement evidence.

For example, a client can use `get_contact` when someone asks how to reach me. The reply explains how to start. The server answers questions about turva.dev itself. It does not scan another domain, run an audit or perform transactions.

## Connect

Streamable HTTP endpoint:

```text
https://mcp.turva.dev/mcp
```

Connect to the hosted server directly. No npm installation, authentication or API key is required. Set the endpoint in an MCP client with Streamable HTTP support. Clients that use a URL-based `mcpServers` configuration commonly accept this shape:

```json
{
  "mcpServers": {
    "turva": {
      "url": "https://mcp.turva.dev/mcp"
    }
  }
}
```

The endpoint expects MCP `POST` requests. Opening `/mcp` in a browser returns `405`. Check reachability through the discovery document instead:

```sh
curl https://mcp.turva.dev/
```

In Windows PowerShell, use `curl.exe` if `curl` resolves to `Invoke-WebRequest`.

The server is listed in the official MCP registry as `dev.turva/turva-mcp` and in the [Glama MCP directory](https://glama.ai/mcp/connectors/dev.turva/turva-mcp).

## Try a tool

Once connected, call `get_contact` with an empty argument object. In an MCP client SDK, the call is:

```js
const result = await client.callTool({ name: "get_contact", arguments: {} });
const contact = result.structuredContent;
console.log(contact.email, contact.first_reply);
```

Here `client` is your connected MCP client. The same JSON is also in `result.content[0].text` for clients that read text only. This excerpt from the response shows the contact fields maintained in [src/index.ts](src/index.ts):

```json
{
  "email": "info@turva.dev",
  "location": "Tampere, Finland",
  "engagement": "async_only",
  "first_reply": "Within one business day, in writing, by email or Signal. LinkedIn messages have no set reply time. Weekends: no guaranteed response time."
}
```

The full response also includes the other contact channels, the steps for starting an engagement and an `operator` object that says who runs turva.dev.

Without an SDK, a request on the current protocol lane needs four headers and one `_meta` object, which sits in `params` of the JSON-RPC body:

- The `Content-Type: application/json` header.
- The `MCP-Protocol-Version` header.
- The `Mcp-Method` header.
- The `Mcp-Name` header on `tools/call`.
- A `_meta` object in `params` that names the protocol version and the client's capabilities.

The MCP specification also requires a client to send `Accept: application/json, text/event-stream`. This server does not check it on the current lane, but the call below sends it, as a standard client does.

The same call with `curl`:

```sh
curl https://mcp.turva.dev/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: tools/call" \
  -H "Mcp-Name: get_contact" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_contact","arguments":{},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
```

The answer is one JSON-RPC response, and the contact data is in `result.structuredContent`.

## Tools

Eight read-only tools, each idempotent. Each returns its data as `structuredContent`, which the tool's `outputSchema` describes, and as the same JSON in a text block. Six tools take no arguments: the input schema allows none, and a call that passes one returns a tool error. `get_page` takes a `path` on turva.dev and `search_pages` a `query`, and a call with any other argument returns a tool error. There are no write tools or transaction tools.

| Tool | Returns |
| --- | --- |
| `get_services` | The engagement terms, the service catalog (audit, advisory, implementation, MCP server security test, agent operations and MCP server design) and pricing (three fixed list prices and three on request), plus the correction add-on, which has a fixed price and is sold only with the audit it follows, and active security testing, an add-on to the audit priced by quote. Also the contract terms of the legal page, quoted in full, and the outline of the published sample audit report |
| `get_agent_readiness` | turva.dev's agent-readiness score, category scores, measurement date and a link to the scanner start page |
| `get_security_evidence` | Public Hardenize and Internet.nl results for turva.dev, with their measurement date |
| `get_principles` | The principles covering written work, access and verification |
| `get_contact` | Who runs turva.dev, its business details and legal page, the contact channels, the first-reply time, the first steps to start an audit and every privacy section of the legal page |
| `get_page_index` | The pages of turva.dev, read from the site's `/llms.txt` when the tool is called: the main pages, the sample report, the guides and the blog posts, grouped by the index's own sections, each with its title and a path that `get_page` accepts as it stands. Also the number of pages listed and of links not listed. It takes no arguments |
| `search_pages` | At most ten pages that the site's search finds for a `query`, best match first, each with its title, its description and a path that `get_page` accepts. Also which search answered: Cloudflare AI Search or the site's own keyword match |
| `get_page` | The markdown of one page on turva.dev, read from the site when the tool is called, by path. Find the paths with `search_pages` or `get_page_index`. A call with `/llms.txt` returns the raw index. The result holds the path, the HTTP status, the content type, the text and its size in bytes |

## Evidence

The responses of the five tools that return fixed data come from static TypeScript objects bundled with the Worker. They do not depend on a live upstream request. `get_page`, `get_page_index` and `search_pages` are the exception: they read turva.dev through a service binding to the main turva.dev Worker when they are called, so their answer is the page, the index of pages or the search result as the site serves it at that moment. The measurement tools include a `measured_at` date and public verification links, so compare the recorded values with a fresh scan when current status matters.

The bundled snapshot records 100/100, Level 5 Agent-Native on [isitagentready.com](https://isitagentready.com/), 98/100 on the [Internet.nl website test](https://internet.nl/site/turva.dev/) and 90/100 on its [email test](https://internet.nl/mail/turva.dev/). It also records that all 24 categories passed on [Hardenize](https://www.hardenize.com/report/turva.dev). The isitagentready.com reading is dated 2026-12-08, and the Hardenize and Internet.nl readings are dated 2026-12-08. They come from third parties. This server did not produce any of the scores.

## Endpoints

| Method and path | Behavior |
| --- | --- |
| `POST /mcp` | MCP over Streamable HTTP. A body over 64 KiB receives `413`, a body that is not declared as JSON receives `415`, and a JSON-RPC batch receives `400` with error `-32600` |
| `GET`, `HEAD`, `PUT`, `PATCH` or `DELETE` on `/mcp` | `405` with `Allow: POST, OPTIONS`. No GET stream or session teardown |
| `OPTIONS /mcp` | `200` for an accepted MCP preflight, `403` when the browser `Origin` is not allowed |
| `/mcp/` | `308` to `/mcp`, keeping the method and the query string. A preflight `OPTIONS` is answered as the one for `/mcp`, because a browser does not follow a redirect on a preflight |
| `GET /mcp/server-card` | The MCP server card, as `application/mcp-server-card+json` with an `ETag` and the CORS headers of the card specification. A matching `If-None-Match` receives `304` |
| `GET /` | Minimal discovery JSON with the server name, transport and endpoint |
| `GET /.well-known/mcp` | The same discovery JSON |
| `GET /.well-known/glama.json` | Glama domain-verification document |
| `OPTIONS` on any other path | `204` discovery CORS preflight with `Allow: GET, HEAD, OPTIONS` |
| Any method other than `GET`, `HEAD` or `OPTIONS` on any path other than `/mcp` and `/mcp/` | `405` with `Allow: GET, HEAD, OPTIONS` |
| `GET` or `HEAD` on any other path | `404` |

`HEAD` on a discovery document or the server card returns headers without a body. Both carry `Cache-Control: public, max-age=3600`, the same hour that `tools/list` and `server/discover` declare on the current lane.

The server card lists no tools, because a client reads them from the running server with `tools/list`. The main site serves the same bytes at [turva.dev/.well-known/mcp/server-card.json](https://turva.dev/.well-known/mcp/server-card.json) and publishes their signature in [signatures.json](https://turva.dev/.well-known/signatures.json).

## Protocol and implementation

A single Cloudflare Worker built on the Cloudflare Agents SDK serves the endpoint through `createMcpHandler` from `agents/mcp/server`, and it creates a fresh `McpServer` from `@modelcontextprotocol/server` for each request. There is no Durable Object or persistent MCP session.

The current protocol lane uses revision `2026-07-28`. A legacy lane at the same endpoint serves 2025-era clients. That lane is an adapter in the Agents SDK, and it answers through the web-standard server transport of `@modelcontextprotocol/server`. The legacy lane sends the response as the first event of its stream, without a priming event, because the SDK adapter writes that stream.

The server also negotiates revision `2025-03-26`, which requires a server to accept JSON-RPC batches. This endpoint refuses every batch sent as JSON within the 64 KiB body limit with `400` and error `-32600` on both lanes. One POST must not carry many `tools/call` requests past the rate limit.

[docs/protocol.md](docs/protocol.md) describes the protocol-level refusals in detail: their error codes, the header checks and the order of the checks. The header, `Accept` and notification rules in short:

A request is on the current lane only when `MCP-Protocol-Version` is exactly `2026-07-28`. On the current lane every request must also carry `Mcp-Method`, plus `Mcp-Name` for `tools/call`, and a request without one of them receives `400` with error `-32020`. The exceptions, such as a `tools/call` whose body has no tool name, are in [docs/protocol.md](docs/protocol.md). A request that lacks `MCP-Protocol-Version` is on the legacy lane and is not refused for that alone. It receives the same `400` and error `-32020` only when it also carries an `Mcp-Method` header or the `_meta` protocol-version key. On the current lane nothing checks `Accept`, while the legacy lane answers `406` unless `Accept` lists both `application/json` and `text/event-stream`. A JSON-RPC notification is passed to the SDK without this header check.

`server/discover` is supplied by `@modelcontextprotocol/server`. It declares the `tools` capability with `listChanged: false`, because the tool set changes only on deploy and the server sends no change notifications. It also returns short instructions that say which tool answers which question.

The discovery documents and the data of the five tools that return fixed data are compiled into the Worker. This Worker is separate from the main turva.dev Worker, so changes here do not change the website. The only call this Worker makes to another Worker is the read of the site by `get_page`, `get_page_index` and `search_pages`, through the `SITE` service binding in `wrangler.jsonc`.

## Dependencies

The code imports `@modelcontextprotocol/server`, `agents` and `zod`. `package.json` also lists `@modelcontextprotocol/client` and `@modelcontextprotocol/sdk`, which the code does not import. The `agents` version pinned in `package.json` declares all three MCP packages as peer dependencies: `@modelcontextprotocol/sdk` at an exact version, and `@modelcontextprotocol/client` and `@modelcontextprotocol/server` as version ranges. Of those three, only `@modelcontextprotocol/client` is a required peer. `@modelcontextprotocol/sdk` and `@modelcontextprotocol/server` are marked optional in the `peerDependenciesMeta` of the pinned `agents` version. They are listed directly because the Worker imports the server package and the lockfile pins the sdk package on purpose. Neither `@modelcontextprotocol/client` nor `@modelcontextprotocol/sdk` is in the built Worker.

## Security and operating limits

This server has no write path and returns only public data. What it has to withstand is abuse of the endpoint itself. That means load from one address, requests built to be expensive and a page on another site that calls it from a visitor's browser.

- Public and unauthenticated by design. Every exposed value is already public.
- Read-only MCP annotations on every tool. No destructive or open-world operation is declared, and only `get_page` and `search_pages` take an argument.
- `get_page` can read turva.dev and nothing else. It calls the site only through the `SITE` service binding, which stays inside Cloudflare and cannot be pointed at another host, and it sends a GET request with `Accept: text/markdown` and a fixed `CF-Connecting-IP` value, so of the caller's request only the path is passed on, with no header and no caller address. The `path` must start with a single slash, hold printable ASCII only and no space, backslash, query string or fragment, and the URL parser must return it unchanged under `https://turva.dev`. The tool does not follow a redirect, answers a status other than 2xx as a tool error with the status, accepts only a `text/markdown` or `text/plain` answer, refuses an answer over 262144 bytes instead of cutting it, and gives up after 8 seconds. All `get_page` calls share one rate-limit bucket on the site, so a burst from anyone can make the next calls answer 429.
- `get_page_index` reads `/llms.txt` and nothing else, through the same `SITE` service binding, code path, limits and shared rate-limit bucket as `get_page`. It takes no argument. It lists only links to `https://turva.dev` with no query string or fragment whose path `get_page` accepts and whose last path segment has no file extension or ends in `.md` or `.txt`, so every listed path can be passed to `get_page` unchanged and a feed, a JSON or signature file or an image is not listed. It lists a page once and stops at 500 pages. The count of links not listed covers only a bullet list item, one that starts with `-`, `*` or `+`, whose link has the form `[text](address)` with no space or parenthesis in the address, and a bullet item whose link text holds nested square brackets, even when its link has a title after its address. A numbered list item and a reference-style link are neither listed nor counted, and neither is a link with a title after its address, no nested square brackets in its text and no other link on the same line. The Agent endpoints section is skipped whole, from its level 2 heading to the next level 2 heading: its links are not listed or counted.
- `search_pages` calls only `/.well-known/search` on turva.dev, through the same `SITE` service binding, limits and shared rate-limit bucket as `get_page`. The path is fixed, and the query of 1 to 200 UTF-16 code units can only become the value of `q`. Of the caller's request only the query text is forwarded. The site passes that text to Cloudflare AI Search, up to a rate limit on those queries. Above the limit, and whenever AI Search gives no usable result, the site's own keyword match answers. An answer in a form this Worker does not know becomes a tool error.
- Rate limit: about 100 requests per 60 seconds per client IP, then `429` with `Retry-After: 60`. `get_page`, `get_page_index` and `search_pages` have a second limit of about 25 calls per 60 seconds per client, counted together. A call over that limit returns a tool error that says when to try again. An IPv6 client is counted by its /64 prefix and an IPv4 client by its full address. Cloudflare's rate-limiting binding keeps a separate, approximate count in each location, so a burst can pass more requests before the first `429`. The endpoint fails open if the rate-limiter binding is missing or errors, and so does the second limit.
- Request size: a body over 64 KiB receives `413` before the handler reads it.
- Browser CORS on `/mcp` accepts an `Origin` whose hostname is `turva.dev`, on any port and on any scheme that has a serialized origin, such as `https` or `http`, and refuses every other origin with `403`. A batch sent as JSON and an oversized body are refused before the origin check. A present `Origin` must also be a serialized origin, the form a browser sends, so a value with a path, user information, a fragment, a trailing slash, a default port written out such as `:443` or capital letters in the scheme or host is refused with `403`. The Workers runtime leaves out a header whose value is empty, so a request with an empty `Origin` is answered like one without it. The response always carries `Access-Control-Allow-Origin: https://turva.dev`. A browser page on another scheme or port of `turva.dev` therefore passes this check, and the browser's own CORS check then refuses it. Non-browser MCP clients normally send no `Origin` header and can connect directly. Discovery documents use open CORS so directories can read them.
- The code does not store request bodies, client identities or tool inputs. The text of a search is part of the address that `search_pages` requests from the site, so the site's own Worker log can hold it for at most seven days, a limit stated on [the legal page](https://turva.dev/legal). Cloudflare Workers observability is disabled for this Worker. A rate-limiter failure writes a diagnostic error, and a missing rate-limiter binding writes one warning per Worker instance, both without request data.
- Security headers are applied to MCP and discovery responses.

For private vulnerability reports, see [SECURITY.md](SECURITY.md) or email [info@turva.dev](mailto:info@turva.dev).

## Related tools outside this server

The two checks below are separate tools. They are not MCP tools, and this server does not run them. For checks against another website, use the standalone npm packages:

- [turva-llms-txt-validator](https://www.npmjs.com/package/turva-llms-txt-validator) checks llms.txt structure and home-page discovery declarations. Its [browser version](https://turva.dev/llms-txt-validator) accepts any public domain.
- [markdown-parity-check](https://www.npmjs.com/package/markdown-parity-check) compares the main content of HTML and Markdown pages. Its [browser version](https://turva.dev/markdown-parity-check) checks turva.dev's own published pages only.

The [validator instructions](https://github.com/turva-dev/llms-txt-validator#quick-start) and [comparison instructions](https://github.com/turva-dev/markdown-parity-check#readme) explain the arguments and exit codes.

## Develop and test

Development and the tests need Node.js `^22.19.0 || >=24.11.0`, the range in the `engines` field of `package.json`. The entry point is [src/index.ts](src/index.ts). There is no build step: Wrangler bundles the TypeScript when you run or deploy it, and Node runs the tests by stripping types.

```sh
npm ci --ignore-scripts
npm run dev
npm test
npm run typecheck
```

- `npm ci --ignore-scripts` installs the locked versions without running the install scripts of any dependency, as the workflow does. Bundling, the tests and the type check work without those scripts. The `allowScripts` list in `package.json` is not enough on its own, because npm 11 only warns about a script outside the list and still runs it.
- `npm run dev` starts `wrangler dev` for a local copy of the Worker.
- `npm test` runs `node --experimental-strip-types --test`, which discovers the test files itself. Today they are `test/catalog.test.ts`, `test/claims.test.ts`, `test/docs-2026-12-12.test.ts`, `test/outside-read-2026-12-08.test.ts`, `test/outside-read-2026-12-13.test.ts`, `test/outside-read-2026-12-20.test.ts`, `test/outside-read-2026-12-30.test.ts`, `test/outside-read-2026-12-31.test.ts`, `test/outside-read-2026-12-31-b.test.ts`, `test/protocol.test.ts`, `test/ratelimit.test.ts`, `test/security-audit-2026-12-10.test.ts`, `test/skipped-links-order-2026-12-13.test.ts`, `test/tag-strip-sources.test.ts`, `test/tek1083-search-pages.test.ts`, `test/wave3.test.ts` and `test/wave4.test.ts`.
- `npm run typecheck` runs `tsc --noEmit` twice, once for `src` with `tsconfig.json` and once for `test` and `test-support` with `tsconfig.test.json`.
- The two `overrides` entries in `package.json` are deliberate. One keeps `@hono/node-server` on a patched release and stays until the MCP SDK itself requires the 2.x adapter. The other keeps `ws`, which only the development tree holds, on a patched release until `miniflare` itself declares one. [SECURITY.md](SECURITY.md) explains both.

[The workflow](.github/workflows/ci.yml) runs on every push and pull request with read-only permissions, and a maintainer can also start it by hand. It has one job, `test`, on Node.js 22, 24 and 26. The job runs `npm ci --ignore-scripts`, then `npm audit --omit=dev --audit-level=moderate`, then `npm test` and `npm run typecheck`. A runtime dependency with a moderate or worse advisory fails the build at the audit step. Nothing in the workflow deploys.

The server source and the tests are TypeScript. The dated history of the move is in [docs/history.md](docs/history.md).

## Deploy your own copy

This repository is MIT licensed and can be adapted for another site. Before deploying a fork:

1. Replace the five static data objects in `src/index.ts` with your own published data: `SERVICES`, `AGENT_READINESS`, `SECURITY_EVIDENCE`, `PRINCIPLES` and `CONTACT`. `CONTACT` holds the maintainer's contact details.
2. Replace the hard-coded `turva.dev` domain, MCP endpoint, browser origin and verification links with values you control. Do the same for `SERVER_CARD` and the `/.well-known/glama.json` route in `src/index.ts` and for the maintainers in `glama.json`.
3. Point the `SITE` service binding in `wrangler.jsonc` at the Worker of your own site and change `SITE_ORIGIN` in `src/index.ts`, or remove `get_page`, `get_page_index` and `search_pages`. `search_pages` also needs a site that answers `/.well-known/search` in the form that `parseSearchAnswer` in `src/index.ts` reads.
4. Give the Worker a unique `name` and rate-limit `namespace_id` values that no other Worker in your Cloudflare account uses.
5. Attach your own custom domain. `workers_dev` and `preview_urls` are disabled in `wrangler.jsonc`.

Run the checks from Develop and test, starting with `npm ci --ignore-scripts`, on the commit you deploy, because Wrangler builds the bundle from your own working tree and `node_modules`, not from a CI run. Then deploy with your Cloudflare account:

```sh
npm run deploy
```

Configure the custom domain under Workers & Pages, your Worker, Settings, Domains & Routes. Use your own hostname and update the discovery endpoint in `src/index.ts` to match it.

## Maintainer

Built by [Erik Rekola](https://github.com/erekola) at [turva.dev](https://turva.dev). Questions about the implementation can go to [info@turva.dev](mailto:info@turva.dev). I work in writing. turva.dev builds servers like this one for other sites as a service, [MCP server design](https://turva.dev/services#mcp-server-design).

The business registration is available in the [Finnish Business Information System](https://tietopalvelu.ytj.fi/yritys/3600281-7).

## License

[MIT](LICENSE).
