import { Messages, i18n } from "@lingui/core";
import { I18nProvider as LinguiProvider } from "@lingui/react";
import { ReactNode, useEffect, useState } from "react";
import { useResolvedLanguage } from "@/store";
import { Locale } from "@ziziyi/utils";
import { messages as defaultMessages } from "../../locales/en.json?lingui";

type LinguiCatalog = {
  messages: Messages;
};

type CatalogModule =
  | LinguiCatalog
  | Messages
  | { default: Messages };

const catalogs = import.meta.glob(
  ["../../locales/*.json", "!../../locales/en.json"],
  {
    query: "?lingui",
    eager: false,
  },
);

i18n.load(Locale.EN, defaultMessages);
i18n.activate(Locale.EN);

async function loadCatalog(locale: Locale): Promise<LinguiCatalog> {
  if (locale === Locale.EN) {
    return { messages: defaultMessages };
  }

  const loader = catalogs[`../../locales/${locale}.json`];

  if (!loader) {
    return loadCatalog(Locale.EN);
  }

  const catalog = (await loader()) as CatalogModule;

  if (hasMessages(catalog)) {
    return { messages: catalog.messages };
  }

  if (hasDefaultMessages(catalog)) {
    return { messages: catalog.default };
  }

  return { messages: catalog };
}

function hasMessages(catalog: CatalogModule): catalog is LinguiCatalog {
  return (
    typeof catalog === "object" &&
    catalog !== null &&
    "messages" in catalog &&
    typeof catalog.messages === "object" &&
    catalog.messages !== null
  );
}

function hasDefaultMessages(
  catalog: CatalogModule,
): catalog is { default: Messages } {
  return (
    typeof catalog === "object" &&
    catalog !== null &&
    "default" in catalog &&
    typeof catalog.default === "object" &&
    catalog.default !== null
  );
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useResolvedLanguage();

  useEffect(() => {
    let cancelled = false;

    loadCatalog(locale).then(({ messages }) => {
      if (cancelled) return;
      i18n.load(locale, messages);
      i18n.activate(locale);
      document.documentElement.lang = locale;
    });

    return () => {
      cancelled = true;
    };
  }, [locale]);

  return <LinguiProvider i18n={i18n}>{children}</LinguiProvider>;
}

// Temporary compatibility hook during call site migration
export function useExtracted() {
  return (input: any, values?: Record<string, any>) => {
    let message =
      typeof input === "string" ? input : input.message || input.id || "";
    if (values) {
      Object.entries(values).forEach(([k, v]) => {
        message = message.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
      });
    }
    return message;
  };
}
