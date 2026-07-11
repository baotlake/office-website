type X2t = Module;

export class X2tConverter {
  private scriptUrl: string;
  private initPromise: Promise<X2t> | null = null;
  public x2t: X2t | null = null;

  constructor({ scriptUrl }: { scriptUrl: string }) {
    this.scriptUrl = scriptUrl;
    this.init();
  }

  public async init() {
    if (this.initPromise) {
      return await this.initPromise;
    }

    this.initPromise = (async () => {
      const script = document.createElement("script");
      script.src = new URL(this.scriptUrl, location.href).href;

      await new Promise<void>((resolve, reject) => {
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Failed to load x2t script"));
        document.head.appendChild(script);
      });

      const x2t = window.Module;
      this.x2t = x2t;
      await new Promise<void>((res) => {
        x2t.onRuntimeInitialized = () => {
          res();
        };
      });

      try {
        x2t.FS.mkdir("/working");
        x2t.FS.mkdir("/working/media");
        x2t.FS.mkdir("/working/fonts");
        x2t.FS.mkdir("/working/themes");
      } catch (err) {
        console.error(err);
      }

      return x2t;
    })();

    return this.initPromise;
  }

  public async convert(
    data: ArrayBuffer,
    inputFormat: string,
    outputFormat: string,
    _options = {
      media: {} as Record<string, ArrayBuffer>,
      fonts: {} as Record<string, ArrayBuffer>,
      themes: {} as Record<string, ArrayBuffer>,
    },
  ) {
    const x2t = await this.init();

    const fileFrom = "/working/doc." + inputFormat;
    const fileTo = "/working/doc." + outputFormat;

    const params = `<?xml version="1.0" encoding="utf-8"?>
<TaskQueueDataConvert
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:xsd="http://www.w3.org/2001/XMLSchema"
>
    <m_sFileFrom>${fileFrom}</m_sFileFrom>
    <m_sThemeDir>/working/themes</m_sThemeDir>
    <m_sFileTo>${fileTo}</m_sFileTo>
    <m_bIsNoBase64>false</m_bIsNoBase64>
    <m_sFontDir>/working/fonts/</m_sFontDir>
</TaskQueueDataConvert>`;

    x2t.FS.writeFile(fileFrom, new Uint8Array(data));
    x2t.FS.writeFile("/working/params.xml", params);
    try {
      // running conversion
      x2t.ccall("main1", ["number"], ["string"], ["/working/params.xml"]);
    } catch (e) {
      console.error(e);
    }

    let output: ArrayBuffer | null = null;
    try {
      output = x2t.FS.readFile(fileTo);
    } catch (e) {
      console.error("Failed reading converted file", e);
    }
    let medias: { name: string; data: Uint8Array }[] = [];
    try {
      medias = await this.readMedia();
    } catch (e) {
      console.error("Failed reading media files", e);
    }

    return { output, medias };
  }

  private async readMedia() {
    const x2t = this.x2t!
    const images: { name: string; data: Uint8Array }[] = [];
    const files = x2t.FS.readdir("/working/media/");
    files.forEach((file: string) => {
      if (file !== "." && file !== "..") {
        const fileData = x2t.FS.readFile("/working/media/" + file, {
          encoding: "binary",
        });
        images.push({
          name: file,
          data: fileData,
        });
      }
    });
    return images;
  }
}

export const converter = new X2tConverter({
  scriptUrl: "/x2t/x2t.js",
});
