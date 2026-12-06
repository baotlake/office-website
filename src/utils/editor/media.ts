/**
 * Media helpers for WebMCP tools: turn image URLs into data URLs the editor
 * can always load and save, and describe/poster video links.
 *
 * parseVideo()/makePoster() mirror public/plugins/video-player/player.js —
 * keep them in sync.
 */

export const EMU_PER_PX = 9525;

export type ResolvedImage = { src: string; width: number; height: number; bytes: number };

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function measure(blob: Blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    // SVG and some formats can't be decoded by createImageBitmap.
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 300, height: img.naturalHeight || 150 });
        img.onerror = () => reject(new Error("The file is not a supported image"));
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * Downloads an image (http(s), data: or blob: URL) in the page and returns it
 * as a data URL with its pixel size. Failing here gives the agent a clear
 * error instead of an empty picture in the document.
 */
export async function resolveImage(source: string, signal?: AbortSignal): Promise<ResolvedImage> {
  if (!/^(https?:|data:image\/|blob:)/i.test(source)) {
    throw new Error("Image source must be an http(s) URL or a data:image/… URL");
  }
  let res: Response;
  try {
    res = await fetch(source, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    throw new Error(
      "Could not download the image (network error or the server does not allow cross-origin requests). " +
        "Use a different URL or pass the image as a data:image/… URL.",
    );
  }
  if (!res.ok) throw new Error(`Could not download the image: HTTP ${res.status}`);
  const blob = await res.blob();
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("Image is larger than 20 MB");
  const type = blob.type || "";
  if (type && !type.startsWith("image/")) {
    throw new Error(`URL did not return an image (content-type: ${type})`);
  }
  const { width, height } = await measure(blob);
  const src = source.startsWith("data:") ? source : await blobToDataUrl(blob);
  return { src, width, height, bytes: blob.size };
}

/** Fits (w, h) into the requested box, keeping the aspect ratio. Returns px. */
export function fitSize(
  natural: { width: number; height: number },
  want: { width?: number; height?: number },
  max: { width: number; height: number },
) {
  const ratio = natural.height / natural.width || 9 / 16;
  let width = want.width ?? (want.height ? want.height / ratio : natural.width);
  let height = want.height ?? width * ratio;
  const scale = Math.min(1, max.width / width, max.height / height);
  width *= scale;
  height *= scale;
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

export type VideoInfo = {
  kind: "youtube" | "bilibili" | "vimeo" | "file" | "audio" | "page";
  url: string;
  id?: string;
  /** Thumbnail candidates, best first. */
  posters?: string[];
};

const MEDIA_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov|mp3|m4a|wav|oga|flac|aac)(?:[?#]|$)/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|oga|flac|aac)(?:[?#]|$)/i;

export function parseVideo(raw: string): VideoInfo | null {
  let url: URL;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id: string | null | undefined;
  if (host === "youtu.be") id = url.pathname.slice(1);
  else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
    id = url.searchParams.get("v") || /^\/(?:embed|shorts|live|v)\/([\w-]{6,})/.exec(url.pathname)?.[1];
  }
  if (id && /^[\w-]{6,}$/.test(id)) {
    return {
      kind: "youtube",
      id,
      url: url.href,
      posters: [`https://img.youtube.com/vi/${id}/maxresdefault.jpg`, `https://img.youtube.com/vi/${id}/hqdefault.jpg`],
    };
  }
  if (host === "bilibili.com" || host === "b23.tv") {
    const bv = /\/video\/(BV\w+)/i.exec(url.pathname)?.[1] ?? /\/video\/av(\d+)/i.exec(url.pathname)?.[1];
    if (bv) return { kind: "bilibili", id: bv, url: url.href };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const vm = /\/(?:video\/)?(\d+)/.exec(url.pathname)?.[1];
    if (vm) return { kind: "vimeo", id: vm, url: url.href };
  }
  if (MEDIA_EXT.test(url.pathname)) {
    return { kind: AUDIO_EXT.test(url.pathname) ? "audio" : "file", url: url.href };
  }
  return { kind: "page", url: url.href };
}

/** A 16:9 "play" card used when a video has no usable thumbnail. */
export function makePoster(info: VideoInfo, title?: string) {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, "#1f2937");
  grad.addColorStop(1, "#111827");
  g.fillStyle = grad;
  g.fillRect(0, 0, 1280, 720);
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.beginPath();
  g.arc(640, 330, 92, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#111827";
  g.beginPath();
  g.moveTo(612, 280);
  g.lineTo(612, 380);
  g.lineTo(700, 330);
  g.closePath();
  g.fill();
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.font = "600 44px Helvetica, Arial, sans-serif";
  const fallback = { bilibili: "Bilibili video", vimeo: "Vimeo video", audio: "Audio", file: "Video" } as Record<string, string>;
  let text = title || fallback[info.kind] || "Video";
  if (text.length > 48) text = text.slice(0, 47) + "…";
  g.fillText(text, 640, 520);
  g.fillStyle = "rgba(255,255,255,0.6)";
  g.font = "30px Helvetica, Arial, sans-serif";
  g.fillText(new URL(info.url).hostname, 640, 570);
  return c.toDataURL("image/png");
}

/** Grabs a frame of a direct video file as poster (needs CORS); null on failure. */
export function captureVideoFrame(url: string, timeoutMs = 6000): Promise<ResolvedImage | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let done = false;
    const finish = (value: ResolvedImage | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "auto";
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, (video.duration || 2) / 4);
    };
    video.onseeked = () => {
      try {
        const c = document.createElement("canvas");
        c.width = video.videoWidth;
        c.height = video.videoHeight;
        if (!c.width || !c.height) return finish(null);
        c.getContext("2d")!.drawImage(video, 0, 0);
        const src = c.toDataURL("image/jpeg", 0.85);
        finish({ src, width: c.width, height: c.height, bytes: src.length });
      } catch {
        finish(null); // tainted canvas (no CORS)
      }
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}
