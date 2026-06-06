# Lingui Migration Plan

This document describes how to migrate the website i18n layer from the current
custom `messages/*.json` loader to Lingui, while keeping TanStack Start static
prerendering as the default deployment mode.

Do not migrate everything in one commit. Keep the migration split into the
phases below so each step can be built, previewed, and reverted independently.

## Goals

- Keep the site deployable as a static site.
- Preserve the existing language setting stored in `office-state`.
- Keep lazy-loaded locale catalogs so the initial bundle does not include every
  language.
- Use Lingui extraction for new and changed React copy.
- Avoid Next-specific i18n packages and server-only assumptions.
- Keep a future SSR switch possible without rewriting all translation calls.

## Current State

Relevant files:

- `components/i18n-provider.tsx`
  - Loads `messages/*.json` with `import.meta.glob`.
  - Exposes `useExtracted()` returning a custom `t()` function.
  - Falls back to `messages/en.json`.
- `store/index.ts`
  - Stores `language`.
  - `useResolvedLanguage()` resolves `auto` to a concrete `Locale`.
- `src/routes/__root.tsx`
  - Wraps the app in `I18nProvider`.
  - Currently imports `messages/en.json` directly for the initial catalog.
- `messages/*.json`
  - Existing translation catalogs.
  - Format is flat key/value JSON.

## Recommended Lingui Setup

Install Lingui packages:

```bash
pnpm add @lingui/core @lingui/react
pnpm add -D @lingui/cli @lingui/vite-plugin babel-plugin-macros
```

Notes:

- Lingui 6 requires Node 20+. This project already declares Node `>=22.12.0`,
  so no engine downgrade is needed.
- Keep `@vitejs/plugin-react`; Lingui's React macro transform uses Babel via the
  existing React plugin setup.

Add scripts to `package.json`:

```json
{
  "scripts": {
    "i18n:extract": "lingui extract",
    "i18n:compile": "lingui compile",
    "i18n:check": "lingui extract --clean --overwrite && lingui compile",
    "build": "lingui compile && vite build"
  }
}
```

During the migration, do not make `build` depend on Lingui until catalogs
compile cleanly. Add `i18n:compile` first, then wire it into `build` after the
provider and catalogs are stable.

## Lingui Config

Create `lingui.config.ts`:

```ts
import { defineConfig } from "@lingui/cli";

export default defineConfig({
  sourceLocale: "en",
  locales: [
    "en",
    "am",
    "ar",
    "bg",
    "bn",
    "ca",
    "cs",
    "da",
    "de",
    "el",
    "es",
    "es-419",
    "et",
    "fa",
    "fi",
    "fil",
    "fr",
    "gu",
    "he",
    "hi",
    "hr",
    "hu",
    "id",
    "it",
    "ja",
    "kn",
    "ko",
    "lt",
    "lv",
    "ml",
    "mr",
    "ms",
    "nl",
    "no",
    "pl",
    "pt-BR",
    "pt-PT",
    "ro",
    "ru",
    "sk",
    "sl",
    "sr",
    "sv",
    "sw",
    "ta",
    "te",
    "th",
    "tr",
    "uk",
    "vi",
    "zh-CN",
    "zh-TW"
  ],
  catalogs: [
    {
      path: "locales/{locale}/messages",
      include: ["components", "src", "store", "utils"],
      exclude: ["**/*.gen.ts", "dist", "node_modules"]
    }
  ],
  format: "po"
});
```

Use `locales/{locale}/messages.po` for Lingui catalogs. Do not reuse
`messages/*.json` as the final Lingui catalog directory; keep the old directory
temporarily for migration and diffing.

## Vite Config

Update `vite.config.ts`:

```ts
import { lingui } from "@lingui/vite-plugin";
```

Add the plugin before `tanstackStart()`:

```ts
plugins: [
  tsconfigPaths(),
  tailwindcss(),
  lingui(),
  tanstackStart({
    prerender: {
      enabled: true,
      crawlLinks: false,
      autoStaticPathsDiscovery: false,
    },
    pages: [
      { path: "/" },
      { path: "/about" },
      { path: "/template" },
      { path: "/settings", sitemap: { exclude: true } },
      { path: "/editor", sitemap: { exclude: true } },
    ],
  }),
  viteReact(),
]
```

Keep `viteReact()` installed. Do not reintroduce `jsxInject`; the React plugin is
the correct fix for JSX runtime handling.

## Provider Replacement

Replace the current custom provider with a Lingui-backed provider. Keep the
filename `components/i18n-provider.tsx` during migration so call sites do not all
move at once.

Target implementation:

```tsx
import { i18n } from "@lingui/core";
import { I18nProvider as LinguiProvider } from "@lingui/react";
import { ReactNode, useEffect, useState } from "react";
import { useResolvedLanguage } from "@/store";
import { Locale } from "@ziziyi/utils";

type LinguiCatalog = {
  messages: Record<string, string>;
};

const catalogs = import.meta.glob("../locales/*/messages.po", {
  eager: false,
});

async function loadCatalog(locale: Locale): Promise<LinguiCatalog> {
  const loader = catalogs[`../locales/${locale}/messages.po`];

  if (!loader) {
    if (locale !== Locale.EN) {
      return loadCatalog(Locale.EN);
    }
    return { messages: {} };
  }

  return (await loader()) as LinguiCatalog;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useResolvedLanguage();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadCatalog(locale).then(({ messages }) => {
      if (cancelled) return;
      i18n.load(locale, messages);
      i18n.activate(locale);
      document.documentElement.lang = locale;
      setReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, [locale]);

  return (
    <LinguiProvider i18n={i18n}>
      {ready ? children : null}
    </LinguiProvider>
  );
}
```

Adjust `src/routes/__root.tsx` after this change:

```tsx
<I18nProvider>
  <Outlet />
</I18nProvider>
```

Remove the direct `enMessages` import from `src/routes/__root.tsx`. This also
fixes the current Vite warning where `messages/en.json` is both statically and
dynamically imported.

SSR note:

- For static deployment, the provider can activate locale on the client.
- For future SSR, create one Lingui `i18n` instance per request instead of using
  a shared singleton. Do not solve this now unless SSR is actually enabled.

## Catalog Migration

Lingui extraction works best when source code contains Lingui macros or
components. Existing `messages/*.json` can be migrated in two passes.

Phase 1: bootstrap English catalog.

1. Run `pnpm lingui extract` after adding a few converted call sites.
2. Copy existing English strings from `messages/en.json` into
   `locales/en/messages.po`.
3. Keep message IDs stable by choosing explicit IDs where current translations
   already have stable keys.

Recommended pattern for old key-based messages:

```tsx
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";

const { t } = useLingui();

t(msg({ id: "extension.required", message: "Extension Required" }))
```

Recommended pattern for normal JSX copy:

```tsx
import { Trans } from "@lingui/react/macro";

<Trans>Extension Required</Trans>
```

Phase 2: migrate non-English catalogs.

Write a one-off conversion script only if needed. The script should:

1. Read `messages/en.json`.
2. Read each `messages/{locale}.json`.
3. Map existing English messages to Lingui IDs.
4. Update `locales/{locale}/messages.po`.

Do not keep this script in `build`. It is a migration tool only.

## Call Site Migration Rules

Do not mechanically replace every string in one commit. Convert by component.

Use `<Trans>` for visible JSX text:

```tsx
<Trans>Install Extension</Trans>
```

Use `useLingui()` + `msg()` for attributes, variables, and imperative APIs:

```tsx
const { t } = useLingui();

<button title={t(msg({ id: "new.document", message: "New {type}" }), { type })}>
  ...
</button>
```

Use explicit IDs when:

- The same English text has different meanings.
- Existing translations should be preserved.
- The text is used outside JSX.
- The text includes placeholders.

Let Lingui generate IDs only for simple, one-off UI copy.

Replace `useExtracted()` gradually:

1. Convert one component from `useExtracted()` to `useLingui()`.
2. Run `pnpm i18n:extract`.
3. Fill missing translations or accept English fallback temporarily.
4. Run `pnpm i18n:compile`.
5. Run `pnpm run lint` and `pnpm run build`.

## Language Codes

Keep using `@ziziyi/utils` for language selection:

- `Locale.EN`
- `Locale.ZH_CN`
- `Locale.ZH_TW`
- etc.

Before finalizing, verify Lingui catalog folder names exactly match the values
returned by `useResolvedLanguage()`. If any enum value differs from the existing
file name, add a small mapper:

```ts
function toLinguiLocale(locale: Locale) {
  return locale;
}
```

Do not rename user-facing locale values unless the settings store migration is
handled at the same time.

## Static Build Behavior

For the current static deployment:

- Keep all public pages prerendered in `vite.config.ts`.
- Do not prerender one page per locale until localized URLs are designed.
- Language switching remains client-side and persisted in Zustand.
- Catalogs are loaded on demand from Vite chunks.
- `@lingui/vite-plugin` handles `.po` imports during Vite dev/build.

This keeps behavior close to the current site and avoids accidental SSR
requirements.

Future localized URLs can be added later:

- `/about`
- `/zh-CN/about`
- `/fr/about`

That should be a separate routing project, not part of the Lingui base
migration.

## Validation Checklist

After each migration batch, run:

```bash
pnpm i18n:extract
pnpm i18n:compile
pnpm run lint
pnpm run build
```

Manual checks:

- Open `/`.
- Open `/about`.
- Open `/template`.
- Open `/settings`.
- Change language in settings.
- Reload the page and confirm the selected language persists.
- Check the browser console for hydration warnings.
- Check the network panel and confirm only the selected locale catalog is
  loaded after startup.

Static preview:

```bash
pnpm run start
```

Then verify clean URLs still work through `vite.static.config.ts`.

## Cleanup Checklist

Only after all call sites are migrated:

- Delete `messages/*.json`.
- Delete the old `Translate`, `TranslationInput`, and interpolation logic.
- Delete `useExtracted()`.
- Remove any one-off catalog conversion script.
- Add `lingui compile` to `build`.
- Add `i18n:extract` or `i18n:check` to CI if this repo uses CI.

## Risks And Guardrails

- Macro setup can silently fail if Vite/Babel config is wrong. Verify extracted
  catalogs after converting the first component.
- Do not mix the old `t()` function and Lingui inside the same component long
  term. It makes fallback behavior hard to reason about.
- Avoid generated anonymous IDs for text that already has translations.
- Do not use SSR-specific Lingui request instances while the app is still
  deployed as static files.
- Do not put catalog compilation behind a runtime route. Catalogs should be
  compiled before `vite build`.

## Suggested Migration Order

1. Add Lingui dependencies and `lingui.config.ts`.
2. Add Lingui Vite plugin.
3. Add `i18n:extract` and `i18n:compile` scripts.
4. Convert `components/i18n-provider.tsx` to Lingui, keeping the same exported
   `I18nProvider` name.
5. Update `src/routes/__root.tsx` to stop passing `initialMessages`.
6. Convert one small component, for example
   `components/install-extension-dialog.tsx`.
7. Run extract, compile, typecheck, and build.
8. Convert the remaining `useExtracted()` call sites component by component.
9. Migrate existing translations into Lingui catalogs.
10. Remove old `messages/*.json` only after no code imports them.

## References

- Lingui documentation: https://lingui.dev/
- Lingui configuration reference: https://lingui.dev/ref/conf
- Lingui React tutorial: https://lingui.dev/tutorials/react
- Lingui Vite plugin: https://lingui.dev/ref/vite-plugin
