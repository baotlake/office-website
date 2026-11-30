/**
 * Minimal WebMCP (https://webmachinelearning.github.io/webmcp/) typings and
 * lookup. Kept free of editor code so app-wide tools can use it cheaply.
 */

export type JsonSchema = Record<string, unknown>;
export type ToolInput = Record<string, unknown>;

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export interface ModelContextTool {
  name: string;
  title?: string;
  description: string;
  inputSchema?: JsonSchema;
  annotations?: {
    readOnlyHint?: boolean;
    consequentialHint?: boolean;
    untrustedContentHint?: boolean;
  };
  execute: (input: ToolInput) => Promise<ToolResult>;
}

export interface ModelContext {
  registerTool(tool: ModelContextTool, options?: { signal?: AbortSignal }): unknown;
  unregisterTool?(name: string): void;
}

/** Spec: `document.modelContext`. Early Chrome previews / polyfills: `navigator.modelContext`. */
export function getModelContext(): ModelContext | null {
  if (typeof document === "undefined") return null;
  const doc = document as Document & { modelContext?: ModelContext };
  const nav = (typeof navigator === "undefined" ? undefined : navigator) as
    | (Navigator & { modelContext?: ModelContext })
    | undefined;
  return doc.modelContext ?? nav?.modelContext ?? null;
}

/** Registers tools until `signal` aborts (also for implementations without AbortSignal support). */
export function registerTools(tools: ModelContextTool[], signal: AbortSignal): boolean {
  const modelContext = getModelContext();
  if (!modelContext) return false;
  for (const tool of tools) {
    try {
      void Promise.resolve(modelContext.registerTool(tool, { signal })).catch((error) =>
        console.warn("[webmcp] registerTool failed:", tool.name, error),
      );
    } catch (error) {
      console.warn("[webmcp] registerTool failed:", tool.name, error);
    }
  }
  if (modelContext.unregisterTool) {
    signal.addEventListener(
      "abort",
      () =>
        tools.forEach((t) => {
          try {
            modelContext.unregisterTool!(t.name);
          } catch {
            // already unregistered via signal
          }
        }),
      { once: true },
    );
  }
  return true;
}

export const toolText = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value ?? null) }],
});

export const toolError = (error: unknown): ToolResult => ({
  content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
  isError: true,
});
