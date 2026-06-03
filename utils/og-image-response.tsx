import { ImageResponse } from "@vercel/og";
import { promises as fs } from "node:fs";
import path from "node:path";

export const ogImageSize = { width: 1200, height: 630 } as const;

export type OgImageOptions = {
  title?: string;
  subtitle?: string;
};

export type OgImageRoute = OgImageOptions & {
  outputPath: string;
};

type OgFont = {
  name: string;
  data: Buffer;
  weight: 400 | 500 | 700 | 900;
  style: "normal";
};

export const ogImageRoutes: OgImageRoute[] = [
  {
    outputPath: "og.png",
  },
  {
    outputPath: "opengraph-image.png",
  },
  {
    outputPath: "template/opengraph-image.png",
    title: "Free Office Templates",
    subtitle: "Word | Excel | PowerPoint - Ready to use",
  },
];

const rootDir = process.cwd();
const publicDir = path.join(rootDir, "public");
const assetsDir = path.join(rootDir, "assets");
const logoPath = path.join(publicDir, "logo.png");
const orange = "#FF5900";

const fontSources = [
  {
    file: "Inter_24pt-Regular.ttf",
    name: "Inter",
    style: "normal",
    weight: 400,
  },
  {
    file: "Inter_24pt-Medium.ttf",
    name: "Inter",
    style: "normal",
    weight: 500,
  },
  {
    file: "Inter_24pt-Bold.ttf",
    name: "Inter",
    style: "normal",
    weight: 700,
  },
  {
    file: "Inter_24pt-Black.ttf",
    name: "Inter",
    style: "normal",
    weight: 900,
  },
  {
    file: "SmileySans-Oblique.ttf",
    name: "Smiley Sans",
    style: "normal",
    weight: 400,
  },
] as const;

const docCards = [
  {
    letter: "W",
    label: "Word",
    background: "linear-gradient(135deg, #2b579a 0%, #3b79d6 100%)",
  },
  {
    letter: "X",
    label: "Excel",
    background: "linear-gradient(135deg, #217346 0%, #2ba362 100%)",
  },
  {
    letter: "P",
    label: "Slides",
    background: "linear-gradient(135deg, #c43e1c 0%, #f05228 100%)",
  },
] as const;

let fontsPromise: Promise<OgFont[]>;
let logoDataUriPromise: Promise<string>;

async function loadFonts() {
  const fonts = await Promise.all(
    fontSources.map(async ({ file, name, style, weight }) => ({
      name,
      style,
      weight,
      data: await fs.readFile(path.join(assetsDir, file)),
    })),
  );

  if (fonts.length === 0) {
    throw new Error("No OG fonts could be loaded from website/assets.");
  }

  return fonts;
}

async function getLogoDataUri() {
  try {
    const logoData = await fs.readFile(logoPath);
    return `data:image/png;base64,${logoData.toString("base64")}`;
  } catch {
    return "";
  }
}

function getFonts() {
  fontsPromise ??= loadFonts();
  return fontsPromise;
}

function getLogo() {
  logoDataUriPromise ??= getLogoDataUri();
  return logoDataUriPromise;
}

function OgLogo({ logoDataUri }: { logoDataUri: string }) {
  if (logoDataUri) {
    return (
      <img
        src={logoDataUri}
        width={52}
        height={52}
        style={{ borderRadius: "14px" }}
      />
    );
  }

  return (
    <div
      style={{
        width: "52px",
        height: "52px",
        borderRadius: "14px",
        background: `linear-gradient(135deg, ${orange} 0%, #ff8c40 100%)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <span
        style={{
          color: "#ffffff",
          fontSize: "32px",
          fontWeight: 900,
        }}
      >
        Z
      </span>
    </div>
  );
}

function DocumentCard({ card }: { card: (typeof docCards)[number] }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        width: "240px",
        height: "100px",
        borderRadius: "20px",
        background: card.background,
        padding: "0 28px",
        border: "1px solid rgba(255,255,255,0.15)",
        boxShadow: "0 12px 40px rgba(0,0,0,0.4)",
      }}
    >
      <span
        style={{
          color: "#ffffff",
          fontSize: "48px",
          fontWeight: 900,
          lineHeight: 1,
        }}
      >
        {card.letter}
      </span>
      <span
        style={{
          color: "#ffffff",
          fontSize: "22px",
          fontWeight: 600,
          opacity: 0.85,
          marginLeft: "16px",
        }}
      >
        {card.label}
      </span>
    </div>
  );
}

function OgImage({ logoDataUri, title, subtitle }: OgImageOptions & { logoDataUri: string }) {
  const line1 = title || "Open & Edit Office Documents";
  const line2 = subtitle || "No upload - No server - Fully private";

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#0a0a0a",
        color: "#ffffff",
        fontFamily: "Inter",
        display: "flex",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "-150px",
          right: "-100px",
          width: "700px",
          height: "700px",
          borderRadius: "9999px",
          background:
            "radial-gradient(circle, rgba(255, 89, 0, 0.15) 0%, transparent 70%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: "-200px",
          left: "-150px",
          width: "600px",
          height: "600px",
          borderRadius: "9999px",
          background:
            "radial-gradient(circle, rgba(255, 89, 0, 0.08) 0%, transparent 70%)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flex: 1,
          padding: "64px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
          }}
        >
          <OgLogo logoDataUri={logoDataUri} />
          <span
            style={{
              marginLeft: "16px",
              fontSize: "30px",
              fontWeight: 700,
              letterSpacing: "-0.02em",
            }}
          >
            ZIZIYI Office
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: "-20px",
          }}
        >
          <div
            style={{
              fontSize: "72px",
              fontWeight: 800,
              letterSpacing: "-0.03em",
              lineHeight: 1.05,
            }}
          >
            {line1}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              marginTop: "24px",
            }}
          >
            <div
              style={{
                width: "40px",
                height: "4px",
                marginRight: "16px",
                borderRadius: "2px",
                background: orange,
              }}
            />
            <span
              style={{
                color: "rgba(255,255,255,0.5)",
                fontSize: "24px",
                fontWeight: 500,
              }}
            >
              {line2}
            </span>
          </div>
        </div>

        <div style={{ display: "flex" }}>
          <span
            style={{
              color: "rgba(255,255,255,0.3)",
              fontSize: "20px",
              fontWeight: 400,
            }}
          >
            office.ziziyi.com
          </span>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          paddingRight: "64px",
          width: "320px",
          gap: "16px",
        }}
      >
        {docCards.map((card) => (
          <DocumentCard key={card.letter} card={card} />
        ))}
      </div>
    </div>
  );
}

export async function createOgImageResponse(options: OgImageOptions = {}) {
  const [fonts, logoDataUri] = await Promise.all([getFonts(), getLogo()]);

  return new ImageResponse(<OgImage logoDataUri={logoDataUri} {...options} />, {
    ...ogImageSize,
    fonts,
  });
}
