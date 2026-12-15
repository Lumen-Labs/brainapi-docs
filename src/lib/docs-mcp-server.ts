import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getPublishedV2Page,
  getPublishedV2Pages,
  source,
} from "@/lib/source";
import { getLLMText } from "@/lib/get-llm-text";
import { absoluteDocsUrl } from "@/lib/site";
import { searchAPI } from "@/lib/search-api";

async function searchDocs(query: string, tag?: "v1" | "v2") {
  return searchAPI.search(query, { tag: tag ?? "v2" });
}

function resolvePage(path: string) {
  const cleaned = path
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/docs/, "")
    .replace(/\.mdx?$/i, "")
    .replace(/\/$/, "");

  if (cleaned.startsWith("/v2") || cleaned.startsWith("v2")) {
    const slug = cleaned
      .replace(/^\/?v2\/?/, "")
      .split("/")
      .filter(Boolean);
    return getPublishedV2Page(slug.length ? slug : undefined);
  }
  if (cleaned.startsWith("/v1") || cleaned.startsWith("v1")) {
    const slug = cleaned
      .replace(/^\/?v1\/?/, "")
      .split("/")
      .filter(Boolean);
    return source.getPage(slug.length ? slug : undefined);
  }

  const asV2 = getPublishedV2Page(
    cleaned.replace(/^\//, "").split("/").filter(Boolean),
  );
  if (asV2) return asV2;
  return source.getPage(
    cleaned.replace(/^\//, "").split("/").filter(Boolean),
  );
}

function listSections(version: "v1" | "v2" | "all" = "v2") {
  const out: { version: string; title: string; url: string; description?: string }[] =
    [];
  if (version === "v1" || version === "all") {
    for (const page of source.getPages()) {
      out.push({
        version: "v1",
        title: page.data.title,
        url: absoluteDocsUrl(page.url),
        description:
          "description" in page.data
            ? (page.data.description as string | undefined)
            : undefined,
      });
    }
  }
  if (version === "v2" || version === "all") {
    for (const page of getPublishedV2Pages()) {
      out.push({
        version: "v2",
        title: page.data.title,
        url: absoluteDocsUrl(page.url),
        description:
          "description" in page.data
            ? (page.data.description as string | undefined)
            : undefined,
      });
    }
  }
  return out.sort((a, b) => a.url.localeCompare(b.url));
}

function extractFirstCodeFence(markdown: string, language?: string) {
  const re = /```([^\n`]*)\n([\s\S]*?)```/;
  const all = [...markdown.matchAll(new RegExp(re, "g"))];
  for (const match of all) {
    const lang = (match[1] || "").trim().toLowerCase();
    if (!language || lang === language.toLowerCase() || lang.startsWith(language.toLowerCase())) {
      return { language: lang || "text", code: match[2].trim() };
    }
  }
  if (all[0]) {
    return {
      language: (all[0][1] || "text").trim() || "text",
      code: all[0][2].trim(),
    };
  }
  return null;
}

export function createDocsMcpServer() {
  const server = new McpServer({
    name: "brainapi-docs",
    version: "1.0.0",
  });

  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };

  server.registerTool(
    "search_docs",
    {
      title: "Search BrainAPI documentation",
      annotations,
      description: "Search BrainAPI documentation. V2 is searched by default; pass tag=v1 only for legacy integrations.",
      inputSchema: {
        query: z.string().describe("Search query"),
        tag: z
          .enum(["v1", "v2"])
          .optional()
          .describe("Optional version filter"),
      },
    },
    async ({ query, tag }) => {
      const results = await searchDocs(query, tag);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "list_sections",
    {
      title: "List documentation sections",
      annotations,
      description: "List documentation pages by version.",
      inputSchema: {
        version: z
          .enum(["v1", "v2", "all"])
          .optional()
          .describe("Which docs set to list (default v2)"),
      },
    },
    async ({ version }) => {
      const sections = listSections(version ?? "v2");
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(sections, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_page",
    {
      title: "Read a documentation page",
      annotations,
      description: "Fetch a documentation page as markdown. Pass a docs path like /v2/ingestion/tasks or a full docs URL.",
      inputSchema: {
        path: z
          .string()
          .describe("Docs path or URL, e.g. /v2/retrieval/context"),
      },
    },
    async ({ path }) => {
      const page = resolvePage(path);
      if (!page) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Page not found: ${path}. Try list_sections or search_docs.`,
            },
          ],
          isError: true,
        };
      }
      const markdown = await getLLMText(page);
      return {
        content: [{ type: "text" as const, text: markdown }],
      };
    },
  );

  server.registerTool(
    "get_code_example",
    {
      title: "Get a code example",
      annotations,
      description: "Extract the first (or language-matched) fenced code example from a docs page.",
      inputSchema: {
        path: z.string().describe("Docs path or URL"),
        language: z
          .string()
          .optional()
          .describe("Preferred fence language, e.g. bash, ts, json"),
      },
    },
    async ({ path, language }) => {
      const page = resolvePage(path);
      if (!page) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Page not found: ${path}`,
            },
          ],
          isError: true,
        };
      }
      const markdown = await getLLMText(page);
      const example = extractFirstCodeFence(markdown, language);
      if (!example) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No code fence found on ${path}`,
            },
          ],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: `\`\`\`${example.language}\n${example.code}\n\`\`\``,
          },
        ],
      };
    },
  );

  return server;
}
