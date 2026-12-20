/**
 * X2T Converter with Web Worker Support
 *
 * This module provides a main-thread proxy that delegates heavy conversion
 * operations to a Web Worker, preventing UI blocking.
 */

import { X2tConvertParams, X2tConvertResult } from "./types";
import { getPreferredEditorVersion } from "./versions";

interface PendingMessage<T> {
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (error: Error) => void;
  /** The worker doing it (an earlier one may still finish its conversions) */
  worker: Worker;
}

type Payload = {
  [key: string]: unknown;
};

interface WorkerResponse {
  id: number;
  type: string;
  payload?: Payload;
  error?: string;
}

export class X2tConverter {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private messageId = 0;
  private pendingMessages = new Map<number, PendingMessage<unknown>>();
  /** Workers of an earlier x2t build, finishing their conversions */
  private retiring = new Set<Worker>();

  /** `base`: the folder of the x2t build to use (versions.ts) */
  constructor(private base: string) {
    // Auto-initialize worker on construction
    if (globalThis.Worker) {
      this.init();
    }
  }

  /**
   * Uses the x2t build in `base` from now on (another editor version).
   * Conversions already started finish with the earlier build.
   */
  public use(base: string) {
    if (base === this.base) return;
    this.base = base;
    const previous = this.worker;
    this.worker = null;
    this.initPromise = null;
    if (previous) {
      this.retiring.add(previous);
      this.retireIfIdle(previous);
    }
    if (globalThis.Worker) this.init();
  }

  private retireIfIdle(worker: Worker) {
    if (!this.retiring.has(worker)) return;
    for (const pending of this.pendingMessages.values()) {
      if (pending.worker === worker) return;
    }
    this.retiring.delete(worker);
    worker.terminate();
  }

  /**
   * Get next unique message ID
   */
  private getNextId(): number {
    return ++this.messageId;
  }

  /**
   * Send message to worker and wait for response
   */
  private sendMessage<T = unknown>(type: string, payload?: Payload) {
    return new Promise<unknown>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const id = this.getNextId();
      this.pendingMessages.set(id, { resolve, reject, worker: this.worker });

      // For convert messages, use Transferable if payload contains ArrayBuffer
      if (type === "convert" && payload?.data instanceof ArrayBuffer) {
        this.worker.postMessage({ id, type, payload }, [payload.data]);
      } else {
        this.worker.postMessage({ id, type, payload });
      }
    }) as Promise<T>;
  }

  /**
   * Handle worker response messages
   */
  private handleWorkerMessage = (event: MessageEvent<WorkerResponse>) => {
    const { id, type, payload, error } = event.data;

    // Skip ready message
    if (type === "ready") {
      console.log("[X2tConverter] Worker ready");
      return;
    }

    const pending = this.pendingMessages.get(id);
    if (!pending) return;

    this.pendingMessages.delete(id);

    if (type === "error") {
      pending.reject(new Error(error || "Unknown worker error"));
    } else {
      pending.resolve(payload);
    }
    this.retireIfIdle(pending.worker);
  };

  /**
   * Handle worker errors
   */
  private handleWorkerError = (error: ErrorEvent) => {
    console.error("[X2tConverter] Worker error:", error);

    // Reject the failed worker's pending messages
    const failed = error.target;
    for (const [id, pending] of this.pendingMessages) {
      if (failed && pending.worker !== failed) continue;
      pending.reject(new Error(`Worker error: ${error.message}`));
      this.pendingMessages.delete(id);
    }
  };

  /**
   * Initialize the worker (automatically called on construction)
   */
  public init(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        // Create a classic worker URL that Vite can bundle in development.
        // Worker auto-initializes x2t internally
        this.worker = new Worker(new URL("./x2t.worker.ts", import.meta.url));

        // Set up message handlers
        this.worker.onmessage = this.handleWorkerMessage;
        this.worker.onerror = this.handleWorkerError;
        // Which x2t build to load
        this.worker.postMessage({ type: "init", payload: { base: this.base } });

        console.log("[X2tConverter] Worker created");
        resolve();
      } catch (err) {
        this.initPromise = null;
        reject(err);
      }
    });

    return this.initPromise;
  }

  /**
   * Convert document from one format to another
   */
  public async convert({
    data,
    fileFrom,
    fileTo,
    formatFrom,
    formatTo,
    media,
    fonts,
    themes,
    pdfBin,
    noBase64,
    changes,
    thumbnail,
  }: X2tConvertParams): Promise<X2tConvertResult> {
    await this.init();

    const cloneMap = (map?: { [key: string]: Uint8Array }) => {
      if (!map) return undefined;
      return Object.fromEntries(
        Object.entries(map).map(([key, value]) => [key, value.slice(0)]),
      );
    };

    // Clone ArrayBuffer since it will be transferred
    const dataClone = data && data.slice(0);

    const payload = {
      data: dataClone,
      fileFrom,
      fileTo,
      formatFrom,
      formatTo,
      media: cloneMap(media),
      fonts: cloneMap(fonts),
      themes: cloneMap(themes),
      pdfBin: pdfBin?.slice(0),
      noBase64,
      changes: changes?.slice(0),
      thumbnail,
    };
    return this.sendMessage<X2tConvertResult>("convert", payload);
  }

  /**
   * Terminate the worker and release resources
   */
  public terminate(): void {
    if (this.worker) {
      // Reject all pending messages
      for (const [id, pending] of this.pendingMessages) {
        pending.reject(new Error("Worker terminated"));
        this.pendingMessages.delete(id);
      }

      this.worker.terminate();
      this.worker = null;
      this.initPromise = null;
      console.log("[X2tConverter] Worker terminated");
    }
  }

  /**
   * Check if worker is initialized
   */
  public get isInitialized(): boolean {
    return this.worker !== null && this.initPromise !== null;
  }
}

// Default converter instance
// The x2t of the version new documents open with (the site's service worker
// loads it from the browser extension when it holds it): the editor server
// switches it per document
export const converter = new X2tConverter(getPreferredEditorVersion().x2t);
