import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { I18nProvider } from "@/components/i18n-provider";
import { MainLayout } from "@/components/main/main-layout";
import { ProgressProvider } from "@/components/progress-provider";
import { PwaProvider } from "@/components/pwa-provider";
import { WebMcpAppTools } from "@/components/webmcp/app-tools";
import stylesheet from "@/styles/app.css?url";

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "ZIZIYI Office",
  url: "https://office.ziziyi.com",
  description:
    "Open, view, and edit Word, Excel, and PowerPoint documents directly in your browser. No upload, no server — your files stay private.",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
  featureList: [
    "Edit DOCX, XLSX, PPTX files",
    "No file upload required",
    "Privacy-first — files stay local",
    "Free templates",
    "Browser extension for drag & drop",
  ],
};

const preloadThemeScript = `
(() => {
  const theme = document.cookie.match(/theme=([^;]+)/)?.[1] || "";
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = theme === "dark" || (dark && theme !== "light");
  document.documentElement.classList.toggle("dark", isDark);
})();
`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "ZIZIYI Office" },
      { name: "twitter:creator", content: "@nicezizi" },
      { name: "theme-color", content: "#ff5900" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "stylesheet", href: stylesheet },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/logo.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/logo.png" },
    ],
  }),
  notFoundComponent: NotFoundPage,
  shellComponent: RootDocument,
});

function NotFoundPage() {
  return (
    <MainLayout>
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="mx-auto flex max-w-md flex-col items-center text-center">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FileQuestion className="h-8 w-8" />
          </div>
          <h2 className="text-2xl font-semibold tracking-normal text-foreground">
            Page not found
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            The page you opened does not exist or has moved.
          </p>
          <Link
            to="/"
            className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>
        </div>
      </div>
    </MainLayout>
  );
}

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: preloadThemeScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-EFLBPT6TS8" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-EFLBPT6TS8');
`,
          }}
        />
      </head>
      <body>
        <ProgressProvider>
          <I18nProvider>
            <PwaProvider>
              <Outlet />
              <WebMcpAppTools />
            </PwaProvider>
          </I18nProvider>
        </ProgressProvider>
        <Scripts />
      </body>
    </html>
  );
}
