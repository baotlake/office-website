import { converter } from "./x2t";
import { MockSocket } from "./socket";
import {
  User,
  Participant,
  AscSaveTypes,
  ServerOptions,
  DocumentType,
} from "./types";
import {
  getDocumentType,
  getFileExt,
  getFileNameFromUrl,
  normalizeFileType,
} from "./utils";
import { allPlugins, featuredPlugins, getPluginsData } from "./plugins";

const blankDocumentFiles: Partial<Record<DocumentType, string>> = {
  [DocumentType.Word]: "/blank/docx-v1.bin",
  [DocumentType.Cell]: "/blank/xlsx-v1.bin",
  [DocumentType.Slide]: "/blank/pptx-v1.bin",
  [DocumentType.Pdf]: "/blank/pdf-v1.bin",
};

function mergeBuffers(buffers: Uint8Array[]) {
  const totalLength = buffers.reduce((acc, buffer) => acc + buffer.length, 0);
  const mergedBuffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const buffer of buffers) {
    mergedBuffer.set(buffer, offset);
    offset += buffer.length;
  }
  return mergedBuffer;
}

function randomId() {
  return Math.random().toString(36).substring(2, 9);
}

function getUrl(data: Uint8Array, type?: string) {
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], {
    type: type || "application/octet-stream",
  });
  return URL.createObjectURL(blob);
}

export class EditorServer {
  private id = "";
  private socket: MockSocket | null = null;
  private sessionId: string = "session-id";
  private user: User = {
    id: "uid",
    name: "Me",
  };
  private client = {
    buildVersion: "9.3.0",
    buildNumber: 8,
  };
  private participants: Participant[] = [];
  private syncChangesIndex = 0;
  private loadPromise: Promise<void> | null = null;
  private openVersion = 0;

  private file: File | null = null;
  private fileType: string = "docx";
  private title: string = "";
  private fsMap: Map<string, Uint8Array> = new Map();
  private urlsMap: Map<string, string> = new Map();

  private downloadId: string = "";
  private downloadParts: Uint8Array[] = [];

  private options: ServerOptions = {};

  constructor(options: ServerOptions = {}) {
    this.options = options;
    this.send = this.send.bind(this);
    this.handleConnect = this.handleConnect.bind(this);
    this.handleMessage = this.handleMessage.bind(this);
  }

  private beginOpen(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const version = ++this.openVersion;
    return () => {
      signal?.throwIfAborted();
      if (version !== this.openVersion) {
        throw new DOMException("A newer document is being opened", "AbortError");
      }
    };
  }

  async open(
    file: File,
    {
      fileType, fileName, signal,
    }: { fileType?: string; fileName?: string; signal?: AbortSignal } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || file.name;
    const resolvedFileType = fileType || getFileExt(file.name) || "docx";
    const documentType = getDocumentType(resolvedFileType);
    const id = randomId();
    const buffer = await file.arrayBuffer();
    assertCurrent();

    // Cancellable callers commit the session only after reading and conversion
    // finish. Leaving the launch page therefore preserves the previous session.
    const prepared = signal
      ? await this.prepareDocument(buffer, resolvedFileType, assertCurrent)
      : null;
    assertCurrent();
    this.fileType = resolvedFileType;
    this.id = id;
    this.file = file;
    this.title = title;
    if (prepared) {
      this.replaceDocumentData(prepared);
      this.loadPromise = null;
    } else {
      this.loadPromise = this.loadDocument(buffer, resolvedFileType, assertCurrent);
    }

    return {
      id: this.id,
      documentType,
    };
  }

  async openNew(
    fileType = "docx",
    { signal }: { signal?: AbortSignal } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const documentType = getDocumentType(fileType);

    const blankFile = blankDocumentFiles[documentType];
    if (!blankFile) {
      throw new Error(`Cannot create a blank ${documentType} document`);
    }
    const response = await fetch(blankFile, { signal });
    if (!response.ok) {
      throw new Error(`Failed to load blank ${fileType} document`);
    }
    const binData = new Uint8Array(await response.arrayBuffer());
    assertCurrent();

    this.fileType = fileType;
    // TODO: should generate new id?
    this.id = this.id || randomId();
    this.title = "New Document";
    this.file = null;
    this.loadPromise = null;
    this.replaceDocumentData({ output: binData, media: {} });

    return {
      id: this.id,
      documentType: documentType,
    };
  }

  async openUrl(
    url: string,
    {
      fileType,
      fileName,
      signal,
      loader = (url: string) => fetch(url, { signal }).then((res) => res.arrayBuffer()),
    }: {
      fileType?: string;
      fileName?: string;
      signal?: AbortSignal;
      loader?: (url: string) => Promise<ArrayBuffer>;
    } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || getFileNameFromUrl(url) || "Document";
    this.fileType =
      normalizeFileType(fileType) || normalizeFileType(getFileExt(title)) || "docx";
    const documentType = getDocumentType(this.fileType);
    this.id = randomId();
    this.title = title;
    this.loadPromise = this.loadDocument(() => loader(url), this.fileType, assertCurrent);

    return {
      id: this.id,
      documentType,
    };
  }

  getDocument() {
    if (!this.id) {
      throw new Error("Document is not initialized");
    }

    return {
      fileType: this.fileType,
      key: this.id,
      title: this.title,
      url: "/" + this.id,
    };
  }

  hasDocument() {
    return Boolean(this.id);
  }

  getUser() {
    const name = this.options.getState?.().name.trim();
    return {
      ...this.user,
      name: name || "Me",
    };
  }

  private loadDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    const loading = this.prepareDocument(buffer, fileType, assertCurrent).then((data) => {
      assertCurrent();
      this.replaceDocumentData(data);
    });
    // Keep the rejection observable by the editor's auth handler, without an
    // unhandled rejection if this load is superseded before an editor connects.
    void loading.catch(() => {});
    return loading;
  }

  private async prepareDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    if (typeof buffer == "function") {
      buffer = await buffer();
    }
    assertCurrent();

    let output: Uint8Array | null = null;
    let media: { [key: string]: Uint8Array } = {};

    if (fileType == "pdf") {
      output = new Uint8Array(buffer);
    } else {
      const result = await converter.convert({
        data: buffer,
        fileFrom: "doc." + fileType,
        fileTo: "Editor.bin",
      });
      output = result.output;
      media = result.media;
    }
    assertCurrent();

    if (!output) {
      throw new Error("Failed to convert file");
    }

    return { output, media };
  }

  private replaceDocumentData({ output, media }: {
    output: Uint8Array;
    media: Record<string, Uint8Array>;
  }) {
    this.urlsMap.forEach((url) => URL.revokeObjectURL(url));
    this.urlsMap.clear();
    this.fsMap.clear();
    this.fsMap.set("Editor.bin", output);
    this.urlsMap.set("Editor.bin", getUrl(output));
    for (const name in media) {
      this.addMedia(name, media[name]);
    }
  }

  private addMedia(name: string, data: Uint8Array) {
    const pathname = "media/" + name;
    const url = getUrl(data);
    this.fsMap.set(pathname, data);
    this.urlsMap.set(pathname, url);
    return url;
  }

  setClient(info: Partial<typeof this.client>) {
    this.client = {
      ...this.client,
      ...info,
    };
  }

  handleConnect({ socket }: { socket: MockSocket }) {
    console.log("connect: ", socket);

    this.socket = socket;
    this.user = this.getUser();
    const { send, sessionId, client } = this;

    this.participants = [
      {
        connectionId: this.sessionId,
        encrypted: false,
        id: this.user.id,
        idOriginal: this.user.id,
        indexUser: 1,
        isCloseCoAuthoring: false,
        isLiveViewer: false,
        username: this.user.name,
        view: false,
      },
    ];

    socket.server.on("message", this.handleMessage);

    send({
      maxPayload: 100000000,
      pingInterval: 25000,
      pingTimeout: 20000,
      sid: sessionId,
      upgrades: [],
    });

    send({
      type: "license",
      license: {
        type: 3,
        buildNumber: client.buildNumber,
        buildVersion: client.buildVersion,
        light: false,
        mode: 0,
        rights: 1,
        protectionSupport: true,
        isAnonymousSupport: true,
        liveViewerSupport: true,
        branding: false,
        customization: true,
        advancedApi: false,
      },
    });
  }

  handleDisconnect({ socket }: { socket: MockSocket }) {
    console.log("disconnect: ", socket);
    this.socket = null;
  }

  send(...msg: unknown[]) {
    if (!this.socket) {
      console.error("Socket is not connected");
      return;
    }
    console.log("[ws] >> ", ...msg);
    this.socket.server.emit("message", ...msg);
  }

  async handleMessage(msg: Record<string, string>, ...args: unknown[]) {
    console.log("[ws] << ", msg, args);

    const { send, sessionId, participants, user, client } = this;
    const type =
      typeof msg === "object" && msg && "type" in msg ? msg.type : null;
    switch (type) {
      case "auth": {
        const changes: unknown[] = [];
        send({
          type: "authChanges",
          changes: changes,
        });
        send({
          type: "auth",
          result: 1,
          sessionId: sessionId,
          participants: participants,
          locks: [],
          //   changes: changes,
          //   changesIndex: 0,
          indexUser: 1,
          buildVersion: client.buildVersion || "9.3.0",
          buildNumber: client.buildNumber || 9,
          licenseType: 3,
          editorType: 2,
          mode: "edit",
          permissions: {
            comment: true,
            chat: true,
            download: true,
            edit: true,
            fillForms: false,
            modifyFilter: true,
            protect: true,
            print: true,
            review: false,
            copy: true,
          },
        });

        try {
          if (this.loadPromise) {
            await this.loadPromise;
          }
          send({
            type: "documentOpen",
            data: {
              type: "open",
              status: "ok",
              data: {
                ...Object.fromEntries(this.urlsMap),
              },
            },
          });
        } catch (err) {
          console.error(err);
          // TODO: send error message
          send({
            type: "documentOpen",
            data: {
              type: "open",
              status: "ok",
              data: {
                "Editor.bin": "",
              },
            },
          });
        }
        break;
      }
      case "isSaveLock":
        send({
          type: "saveLock",
          saveLock: false,
        });
        break;
      case "saveChanges":
        send({
          type: "unSaveLock",
          index: -1,
          syncChangesIndex: ++this.syncChangesIndex,
          time: +new Date(),
        });
        break;
      case "getLock":
        send({
          type: "getLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        send({
          type: "releaseLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        break;
    }
  }

  async handleRequest(req: Request) {
    const u = new URL(req.url);

    const { id: key, send } = this;
    // console.log("[msg] server: ", u, key);

    if (u.pathname.endsWith("/downloadas/" + key)) {
      const cmd = JSON.parse(u.searchParams.get("cmd") || "{}");
      const buffer = await req.arrayBuffer();

      console.log("downloadAs -> ", cmd, buffer);

      const fileTo = "doc." + cmd.title.split(".").pop();
      let formatTo = cmd.outputformat;
      if (!formatTo && fileTo.endsWith(".pdf")) {
        formatTo = 513;
      }

      const download = async () => {
        const input = mergeBuffers(this.downloadParts);
        let fileFrom = "from.bin";
        if (cmd.format == "pdf") {
          fileFrom = "from.pdf";
        }

        let { output } = await converter.convert({
          data: input.buffer,
          fileFrom: fileFrom,
          fileTo: fileTo,
          formatTo: formatTo,
          media: Object.fromEntries(this.fsMap),
        });
        if (!output && cmd.format == "pdf") {
          output = input;
        }
        if (!output) {
          console.error("Conversion failed");
          // TODO: error message
          return { status: "error" };
        }
        const blob = new Blob([new Uint8Array(output)]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = cmd.title || "test.docx";
        a.click();
        URL.revokeObjectURL(url);

        return { status: "ok" };
      };

      let result = {
        status: "ok",
      };

      switch (cmd.savetype) {
        case AscSaveTypes.PartStart:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          break;
        case AscSaveTypes.Part:
          this.downloadParts.push(new Uint8Array(buffer));
          break;
        case AscSaveTypes.Complete:
          this.downloadParts.push(new Uint8Array(buffer));
          result = await download();
          this.downloadParts = [];
          break;
        case AscSaveTypes.CompleteAll:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          result = await download();
          this.downloadParts = [];
          break;
      }

      setTimeout(() => {
        send({
          type: "documentOpen",
          data: {
            type: "save",
            // status: "ok",
            status: result.status,
            data: "data:,",
            filetype: "pptx",
          },
        });
      }, 100);

      return Response.json({
        status: result.status,
        type: "save",
        data: this.downloadId,
      });
    }

    if (u.pathname.endsWith("/upload/" + key)) {
      const buffer = await req.arrayBuffer();
      const data = new Uint8Array(buffer);
      const filename = Date.now() + ".png";
      const pathname = "media/" + filename;
      const url = this.addMedia(filename, data);
      return Response.json({ [pathname]: url });
    }

    if (u.pathname == "/plugins.json") {
      const state = this.options.getState?.();
      if (state?.plugins == "none") {
        return Response.json({ url: "", pluginsData: [], autostart: [] });
      }
      if (state?.plugins == "all") {
        return Response.json(getPluginsData(allPlugins));
      }
      return Response.json(getPluginsData(featuredPlugins));
    }

    return null;
  }
}
