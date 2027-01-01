# turva-mcp

<p align="center">
  <a href="https://glama.ai/mcp/connectors/dev.turva/turva-mcp"><img src="https://glama.ai/mcp/connectors/dev.turva/turva-mcp/badges/score.svg" alt="turva-mcp on Glama"></a>
</p>

A public, read-only MCP server for [turva.dev](https://turva.dev). An AI client can use it to look up the site's services, contact details, pages and dated measurements. It does not scan other domains.

## Connect

You need no installation, account or API key. Add the endpoint to an MCP client that supports Streamable HTTP:

```json
{
  "mcpServers": {
    "turva": {
      "url": "https://mcp.turva.dev/mcp"
    }
  }
}
```

Opening `/mcp` in a browser returns `405`. Check reachability through the discovery document instead:

```sh
curl https://mcp.turva.dev/
```

The [reference](docs/reference.md#try-a-tool) shows a call from an SDK and with `curl`.

## Tools

Eight read-only tools:

| Tool | Returns |
| --- | --- |
| `get_services` | The engagement terms, the service catalog (audit, advisory, implementation, MCP server security test, agent operations and MCP server design) and pricing (three fixed list prices and three on request), plus the correction add-on, which has a fixed price and is sold only with the audit it follows, and active security testing, an add-on to the audit priced by quote. Also the contract terms and the outline of the sample audit report |
| `get_agent_readiness` | turva.dev's agent-readiness score and its date |
| `get_security_evidence` | Hardenize and Internet.nl results for turva.dev |
| `get_principles` | The principles for written work, access and verification |
| `get_contact` | Who runs turva.dev, how to reach it and how it handles personal data |
| `get_page_index` | The pages of turva.dev, each with a path |
| `search_pages` | At most ten pages that match a `query` |
| `get_page` | The Markdown of one page, by `path` |

The last three read the live site when they are called. The others return data that is compiled into the server.

## Evidence

The bundled snapshot records 100/100, Level 5 Agent-Native on [isitagentready.com](https://isitagentready.com/), 98/100 on the [Internet.nl website test](https://internet.nl/site/turva.dev/) and 90/100 on its [email test](https://internet.nl/mail/turva.dev/). It also records that all 24 categories passed on [Hardenize](https://www.hardenize.com/report/turva.dev). The isitagentready.com reading is dated 2027-01-01, and the Hardenize and Internet.nl readings are dated 2027-01-01.

## Limits

The server allows about 100 requests per 60 seconds per client IP. The three tools that read the live site share a limit of about 25 calls per 60 seconds per client. The [reference](docs/reference.md#security-and-operating-limits) lists every limit.

## Develop

You need Node.js `^22.19.0 || >=24.11.0`.

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run dev
```

To run your own copy, follow [the deployment steps](docs/reference.md#deploy-your-own-copy).

## More

- [Reference](docs/reference.md): endpoints, limits, dependencies and deployment.
- [Protocol details](docs/protocol.md): status codes, error codes and header checks.
- [Security policy](SECURITY.md): how to report a vulnerability.

Built by [Erik Rekola](https://github.com/erekola) at [turva.dev](https://turva.dev), [info@turva.dev](mailto:info@turva.dev). turva.dev is registered in the [Finnish Business Information System](https://tietopalvelu.ytj.fi/yritys/3600281-7). The code is [MIT licensed](LICENSE).
