import { DOCS_BASE, markdownDocsUrl } from "@/lib/site";
import { Callout } from "fumadocs-ui/components/callout";
import type { ReactNode } from "react";
import { BotIcon } from "lucide-react";

export function AgentNote({ children }: { children: ReactNode }) {
  return (
    <Callout
      title="For agents"
      type="info"
      icon={<BotIcon className="size-4" />}
      className="border-dashed"
    >
      <div className="prose-no-margin text-sm [&_ul]:my-2 [&_p]:my-1">
        {children}
      </div>
    </Callout>
  );
}

export function LlmsPointer({ path }: { path: string }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fd-muted-foreground" data-agent-index>
      <a className="underline underline-offset-4" href={markdownDocsUrl(path)} type="text/markdown">
        View Markdown
      </a>
      <a className="underline underline-offset-4" href={`${DOCS_BASE}/llms.txt`}>
        Agent index
      </a>
    </p>
  );
}
