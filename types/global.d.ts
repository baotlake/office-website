interface DocEditorConstructor {
  new (id?: string, config: object): DocEditor;
  defaultConfig: object;
  version(): string;
  warmUp(id?: string): void;
}

interface Window {
  Module: Module;
  DocsAPI?: {
    DocEditor: DocEditorConstructor;
  };
}

interface WorkerGlobalScope {
  Module: Module;
}

interface Module {
  onRuntimeInitialized: () => void;
  ccall: (...args: unknown[]) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  FS: any;
}

declare module "*.json?lingui" {
  import type { Messages } from "@lingui/core";

  export const messages: Messages;
}
