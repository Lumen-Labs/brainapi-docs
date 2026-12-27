import assert from "node:assert/strict";

const site = (process.env.BRAINAPI_SITE_ORIGIN || "https://brain-api.dev").replace(/\/+$/, "");
const app = (process.env.BRAINAPI_APP_ORIGIN || "https://brainapi.lumen-labs.ai").replace(/\/+$/, "");
const docs = (process.env.BRAINAPI_DOCS_ORIGIN || app + "/docs").replace(/\/+$/, "");
const canonical = (process.env.NEXT_PUBLIC_DOCS_ORIGIN || app).replace(/\/+$/, "") + "/docs";
const failures = [];
let passed = 0;

async function check(name, run) {
  try {
    await run();
    passed++;
    console.log("PASS", name);
  } catch (error) {
    failures.push(name);
    console.error("FAIL", name, error.message.slice(0, 320));
  }
}

async function request(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error", ...options });
  assert.equal(response.status, 200, url + " returned " + response.status);
  return response;
}
async function html(url) {
  const response = await request(url);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  const text = (await response.text()).replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  assert.equal(text.match(/<h1\b/gi)?.length, 1, url + " should have one H1");
  assert.doesNotMatch(text, /name="robots"[^>]+noindex/i);
  assert.doesNotMatch(response.headers.get("x-robots-tag") ?? "", /noindex/i);
  return text;
}

// Never send credentials or call an answer, funding or voting tool.
async function mcp(url, method, params = {}) {
  const response = await request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const { result } = await response.json();
  assert.ok(result && !result.isError, url + " failed " + method);
  return result;
}

await check("marketing links to the product docs and public directory", async () => {
  const body = await html(site + "/");
  assert.ok(body.includes('href="' + canonical + '/v2"'), "Missing current documentation link");
  assert.ok(body.includes('href="' + app + '/brains"'), "Missing public directory link");
  assert.ok(body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length > 500);
  assert.ok(body.includes('rel="canonical" href="' + site + '/"'));
});

await check("marketing organization and software structured data", async () => {
  const body = await (await request(site + "/")).text();
  const nodes = [...body.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .flatMap((match) => { const data = JSON.parse(match[1]); return data["@graph"] ?? data; });
  for (const type of ["Organization", "WebSite", "SoftwareApplication"]) {
    assert.ok(nodes.some((node) => [node["@type"]].flat().includes(type) && node.name), "Missing named " + type);
  }
});

await check("default documentation and sitemap", async () => {
  const landing = await fetch(docs, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.ok([301, 308].includes(landing.status), "Expected a permanent V2 redirect. Received " + landing.status + " to " + landing.headers.get("location"));
  assert.equal(new URL(landing.headers.get("location"), docs).pathname, "/docs/v2");
  const xml = await (await request(docs + "/sitemap.xml")).text();
  for (const path of ["/v2", "/v2/quickstart", "/v2/shared-brains", "/v2/agentic/agent-memory"]) {
    assert.ok(xml.includes("<loc>" + canonical + path + "</loc>"), "Missing " + path);
  }
});

await check("published OpenAPI contract", async () => {
  const response = await request(docs + "/openapi.json");
  assert.match(response.headers.get("content-type"), /^application\/json/);
  assert.ok(response.headers.get("etag"), "Missing schema ETag");
  const schema = await response.json();
  assert.match(schema.openapi, /^3\.1\./);
  assert.ok(schema.paths["/retrieve/context"]?.post);
  const ids = new Set();
  for (const item of Object.values(schema.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!/^(get|post|put|delete|patch|head|options|trace)$/.test(method)) continue;
      assert.match(operation.operationId, /^[a-z][a-z0-9_]{0,63}$/);
      assert.ok(operation.description && !ids.has(operation.operationId), operation.operationId);
      ids.add(operation.operationId);
    }
  }
});

await check("documentation index links and public Markdown", async () => {
  const response = await request(docs + "/llms.txt");
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  const text = await response.text();
  assert.equal(text.match(/^# /gm)?.length, 1);
  assert.ok(text.includes("When to use BrainAPI"));
  const broken = [];
  const links = new Set([...text.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((match) => match[1].split("#")[0]));
  for (const url of links) {
    // Limit discovery to the configured origins. MCP links are POST-only.
    if ([app + "/api/hub/mcp", canonical + "/mcp"].includes(url)) continue;
    if (!url.startsWith(canonical + "/") && ![app + "/registry.json", app + "/SKILL.md", app + "/brains", app + "/llms.txt"].includes(url)) {
      broken.push("unexpected target " + url);
      continue;
    }
    const target = url.startsWith(canonical + "/") ? docs + url.slice(canonical.length) : url;
    try {
      const result = await request(target);
      if (url.endsWith(".md")) assert.match(result.headers.get("content-type"), /^text\/markdown/);
      await result.body.cancel();
    } catch (error) {
      broken.push(url + " (" + error.message + ")");
    }
  }
  assert.ok(!broken.length, broken.join(", "));
  for (const path of ["/llms.txt", "/v2/shared-brains.md", "/v2/agentic/agent-memory.md", "/v2/quickstart.md"]) {
    assert.ok(links.has(canonical + path), "Missing " + path);
  }
});

for (const path of ["/v2", "/v2/developers", "/v2/quickstart", "/v2/agentic/agent-memory", "/v2/shared-brains", "/v2/hub-mcp", "/v2/agentic/directory"]) {
  await check("canonical HTML and Markdown " + path, async () => {
    const body = await html(docs + path);
    assert.ok(body.includes('rel="canonical" href="' + canonical + path + '"'));
    assert.ok(body.includes('type="text/markdown" href="' + canonical + path + '.md"'));
    assert.doesNotMatch(body, /\/api\/directory\/|bda_your_key|ask_brain/, "Retired directory instructions in " + path);
  });
}

await check("Docs MCP discovery and public tools", async () => {
  const metadata = await (await request(docs + "/.well-known/mcp.json")).json();
  assert.equal(metadata.transport, "streamable-http");
  assert.equal(metadata.url, canonical + "/mcp");
  assert.equal(metadata.authentication.required, false);
  assert.ok(metadata.servers.some((item) => item.url === app + "/api/hub/mcp"));
  const initialized = await mcp(docs + "/mcp", "initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "brainapi-live-check", version: "1.0.0" },
  });
  assert.ok(initialized.capabilities.tools);
  const { tools } = await mcp(docs + "/mcp", "tools/list");
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["get_code_example", "get_page", "list_sections", "search_docs"]);
});

await check("anonymous directory and Hub MCP discovery", async () => {
  const { tools } = await mcp(app + "/api/hub/mcp", "tools/list");
  for (const name of ["search_brains", "get_brain", "query_brain"]) assert.ok(tools.some((tool) => tool.name === name), name);
  const index = await (await request(app + "/llms.txt")).text();
  assert.ok(index.includes(app + "/registry.json"));
  const registry = await (await request(app + "/registry.json")).json();
  assert.ok(Array.isArray(registry.items));
  await html(app + "/brains");
});

await check("official CLI registry metadata", async () => {
  const metadata = await (await request("https://registry.npmjs.org/brainapi-tui/0.4.0")).json();
  assert.equal(metadata.version, "0.4.0");
  assert.ok(metadata.bin?.brainapi, "brainapi binary is missing");
});

console.log(`Public agent-readiness checks: ${passed} passed, ${failures.length} failed.`);
if (failures.length) process.exitCode = 1;
