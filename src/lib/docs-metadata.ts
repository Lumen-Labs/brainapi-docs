import type { Metadata } from "next";
import { absoluteDocsUrl, markdownDocsUrl } from "@/lib/site";

export function docsMetadata(
  path: string,
  { title, description: summary }: { title: string; description?: string },
): Metadata {
  const canonical = absoluteDocsUrl(path);
  const legacy = path === "/v1" || path.startsWith("/v1/");
  const description = summary || `${title} in the BrainAPI ${legacy ? "V1 (legacy)" : "V2"} API reference.`;
  const label = path === "/v2"
    ? "BrainAPI V2 documentation | Agent memory and specialist brains"
    : legacy
      ? `${title} | BrainAPI V1 (legacy)`
      : title.startsWith("BrainAPI ") ? title : `${title} | BrainAPI`;

  return {
    title: { absolute: label },
    description,
    alternates: {
      canonical,
      types: { "text/markdown": markdownDocsUrl(path) },
    },
    openGraph: {
      title: label,
      description,
      type: "article",
      siteName: "BrainAPI documentation",
      url: canonical,
    },
    twitter: { card: "summary", title: label, description },
  };
}
