interface DocEditorConstructor {
  new (id?: string, config: object): DocEditor;
  defaultConfig: object;
  version(): string;
  warmUp(id?: string): void;
}

interface Window {
  launchQueue?: import("@/utils/pwa").FileLaunchQueue;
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
  FS: any;
}
