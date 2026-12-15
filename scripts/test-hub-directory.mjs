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
for (const [slug, marker] of [["shared-brains", "search_public_brains"], ["hub-mcp", "request_funding"]]) {
  test(`${slug} resolves via HTML, Markdown and Docs MCP`, async () => {
    const path = "/v2/" + slug;
    for (const suffix of ["", ".md"]) {
      const res = await fetch(base + path + suffix, { redirect: "error" });
      assert.equal(res.status, 200);
      assert.ok((await res.text()).includes(marker));
    }
    const result = await mcp("tools/call", { name: "get_page", arguments: { path: "/docs" + path } });
    assert.ok(result.content[0].text.includes(marker));
  });
}
