import assert from "node:assert/strict";
import test from "node:test";

const port = Number(process.env.LOCAL_DOCS_TEST_PORT ?? 3000);
const base = `http://127.0.0.1:${port}/docs`;
async function mcp(method, params = {}) {
  const res = await fetch(base + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    redirect: "error",
  });
  assert.equal(res.status, 200);
  const { result } = await res.json();
  assert.ok(result && !result.isError);
  return result;
}

test("Docs MCP advertises all four read-only tools", async () => {
  const { tools } = await mcp("tools/list");
  assert.deepEqual(tools.map(t => t.name).sort(), ["get_code_example", "get_page", "list_sections", "search_docs"]);
  for (const tool of tools) {
    assert.ok(tool.title?.trim());
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
  }
});

const canonical = (process.env.NEXT_PUBLIC_DOCS_ORIGIN || "https://brainapi.lumen-labs.ai").replace(/\/+$/, "") + "/docs";
async function read(path) {
  const response = await fetch(base + path, { redirect: "error" });
  assert.equal(response.status, 200, path);
  return response;
}
const rawHtml = (html) => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");

test("docs default to V2 and explicit legacy links still work", async () => {
  const landing = await fetch(base, { redirect: "manual" });
  assert.equal(landing.status, 308);
  assert.equal(new URL(landing.headers.get("location"), base).pathname, "/docs/v2");
  assert.match(await (await read("/v1")).text(), /<title>[^<]+V1 \(legacy\)/);
  assert.match(await (await read("/v1.md")).text(), /# Introduction /);
  assert.match(await (await read("/v2.md")).text(), /# BrainAPI V2 /);
  for (const suffix of ["", ".md"]) {
    assert.equal((await fetch(base + "/v2/benchmarks" + suffix)).status, 404);
  }
});

test("every published page and Markdown mirror point to the same canonical guide", async () => {
  const xml = await (await read("/sitemap.xml")).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.equal(new Set(urls).size, urls.length);
  const titleSet = new Set();
  for (const tag of ["v2", "v1"]) {
    const index = await (await read("/llms/" + tag + ".txt")).text();
    const sections = await mcp("tools/call", { name: "list_sections", arguments: { version: tag } });
    const pages = JSON.parse(sections.content[0].text).map((page) => page.url);
    assert.ok(pages.includes(canonical + "/" + tag));
    assert.deepEqual(pages.sort(), urls.filter((url) => url.startsWith(canonical + "/" + tag)).sort());
    for (const url of pages) {
      assert.ok(index.includes("](" + url + ")"), url);
      const path = url.slice(canonical.length);
      const html = rawHtml(await (await read(path)).text());
      assert.ok(html.includes('rel="canonical" href="' + url + '"'), path);
      assert.ok(html.includes('rel="alternate" type="text/markdown" href="' + url + '.md"'), path);
      assert.ok(html.includes('property="og:url" content="' + url + '"'), path);
      const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
      assert.ok(title && !titleSet.has(title), path + " needs a distinct page title");
      titleSet.add(title);
      const md = await read(path + ".md");
      assert.match(md.headers.get("content-type"), /^text\/markdown/);
      assert.equal(md.headers.get("link"), '<' + url + '>; rel="canonical"');
      assert.ok((await md.text()).includes("(" + url + ")"), path);
    }
  }
  assert.equal(titleSet.size, urls.length);
});

for (const [slug, markers] of [
  ["shared-brains", ["search_brains", "get_brain", "query_brain", "seo-google-search-central-jjfg7t", "brainapi-developer-documentation-fghlqe"]],
  ["hub-mcp", ["request_funding", "Hub OAuth", "queryable"]],
  ["agentic/directory", ["Hub OAuth", "api/hub/mcp", "search_brains"]],
  ["agentic/agent-memory", ["Project Fern", "find_memory", "save_memory"]],
  ["quickstart", ["RB-17", "reduce request concurrency"]],
  ["developers", ["Choose a workflow", "find_memory", "Hub MCP"]],
]) {
  test(slug + " gives the same instructions in HTML, Markdown and Docs MCP", async () => {
    const path = "/v2/" + slug;
    const html = rawHtml(await (await read(path)).text());
    const md = await (await read(path + ".md")).text();
    const result = await mcp("tools/call", { name: "get_page", arguments: { path: "/docs" + path } });
    assert.equal(result.content[0].text, md);
    for (const marker of markers) {
      assert.ok(html.includes(marker), "missing HTML marker " + marker);
      assert.ok(md.includes(marker), "missing Markdown marker " + marker);
    }
  });
}

test("discovery points to the docs and the public directory without legacy API instructions", async () => {
  const index = await (await read("/llms.txt")).text();
  assert.ok(index.includes("(" + canonical + "/llms.txt)"));
  assert.doesNotMatch(index, /brain-api\.dev\/llms\.txt/);
  const full = await (await read("/llms-full.txt")).text();
  assert.doesNotMatch(full, /\/api\/directory\/|ask_brain|bda_your_key/);
  assert.match(full, /\/api\/hub\/mcp/);
  assert.ok(full.includes(canonical + "/v2/shared-brains"));
});

test("the connect index links to a readable Markdown guide for every case", async () => {
  const response = await read("/v2/connect/llms.txt");
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  const index = await response.text();
  assert.match(index, /Already connected\?/);
  assert.match(index, /Not connected\?/);
  const guides = [...index.matchAll(/\]\(([^)]+\/v2\/connect[^)]*\.md)\)/g)].map((match) => match[1]);
  const published = (await (await read("/sitemap.xml")).text()).match(/<loc>[^<]+\/v2\/connect[^<]*<\/loc>/g);
  assert.equal(new Set(guides).size, published.length);
  for (const url of guides) {
    const markdown = await read(url.slice(canonical.length));
    assert.match(markdown.headers.get("content-type"), /^text\/markdown/);
  }
  const root = await (await read("/llms.txt")).text();
  assert.ok(root.includes("(" + canonical + "/v2/connect/llms.txt)"));
  const listings = await (await read("/v2/connect/directories.md")).text();
  for (const value of [
    "Official MCP Registry",
    "dev.brain-api/brainapi",
    "https://glama.ai/mcp/servers/Lumen-Labs/brainapi2",
    "https://mcp.tc/i/brainapi",
    "https://mcp.so/servers/brainapi",
    "https://chatgpt.com/plugins",
    "https://claude.ai/customize/connectors",
    "https://cursor.com/marketplace",
    "| Live |",
  ]) {
    assert.ok(listings.includes(value), value);
  }
  assert.doesNotMatch(listings, /Submitted|in review|Draft ready|Parked|invalid_request|platform\.openai\.com/);
});
