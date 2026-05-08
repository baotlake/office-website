interface DocEditorConstructor {
  new (id?: string, config: object): DocEditor;
  defaultConfig: object;
  version(): string;
  warmUp(id?: string): void;
}

interface Window {
  DocsAPI?: {
    DocEditor: DocEditorConstructor;
  };
}

interface Module {
  onRuntimeInitialized: () => void;
  ccall: (...args: unknown[]) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  FS: any;
}
