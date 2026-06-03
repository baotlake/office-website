import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import enMessages from "@/messages/en.json";
import { useResolvedLanguage } from "@/store";
import { Locale } from "@ziziyi/utils";

type Messages = Record<string, string>;
type TranslationInput = string | { id?: string; message?: string };
type TranslationValues = Record<string, string | number>;
type Translate = (input: TranslationInput, values?: TranslationValues) => string;

const messagesCache: Partial<Record<Locale, Messages>> = {
  [Locale.EN]: enMessages as Messages,
};
const messageModules = import.meta.glob("../messages/*.json");
const baseMessages = enMessages as Messages;
const baseKeyByMessage = new Map(
  Object.entries(baseMessages).map(([key, value]) => [value, key]),
);

const I18nContext = createContext<Translate>(() => "");

async function loadMessages(locale: Locale): Promise<Messages> {
  if (messagesCache[locale]) {
    return messagesCache[locale]!;
  }

  try {
    const loader = messageModules[`../messages/${locale}.json`];
    if (!loader) {
      throw new Error(`Missing locale messages for ${locale}`);
    }
    const messages = ((await loader()) as { default: Messages }).default;
    messagesCache[locale] = messages;
    return messages;
  } catch {
    if (locale !== Locale.EN) {
      return loadMessages(Locale.EN);
    }
    return baseMessages;
  }
}

function interpolate(message: string, values?: TranslationValues) {
  if (!values) return message;
  return message.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? `{${key}}`));
}

function createTranslator(messages: Messages): Translate {
  return (input, values) => {
    const fallbackText =
      typeof input === "string" ? input : input.message || input.id || "";
    const explicitId = typeof input === "string" ? undefined : input.id;
    const baseKey =
      (explicitId && (messages[explicitId] ? explicitId : undefined)) ||
      (explicitId && baseMessages[explicitId] ? explicitId : undefined) ||
      baseKeyByMessage.get(fallbackText);
    const translated = (baseKey && messages[baseKey]) || fallbackText;
    return interpolate(translated, values);
  };
}

interface I18nProviderProps {
  children: ReactNode;
  initialMessages: Messages;
}

export function I18nProvider({ children, initialMessages }: I18nProviderProps) {
  const locale = useResolvedLanguage();
  const [messages, setMessages] = useState<Messages>(initialMessages);

  useEffect(() => {
    loadMessages(locale).then((loadedMessages) => {
      setMessages(loadedMessages);
    });
  }, [locale]);

  const translate = useMemo(() => createTranslator(messages), [messages]);

  return <I18nContext.Provider value={translate}>{children}</I18nContext.Provider>;
}

export function useExtracted(): Translate {
  return useContext(I18nContext);
}
