import { Github, ShieldCheck, Heart, ArrowUpRight } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { usePageTitle } from "@/hooks/use-page-title";
import { Logo } from "../svg";

export function AboutView() {
  useLocale();
  usePageTitle(m.about_page_title());

  return (
    <div className="max-w-3xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-muted/40 p-6 sm:flex-row sm:items-center sm:p-7 dark:bg-white/[0.03]">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-border/80 bg-white shadow-xs dark:bg-white/[0.05]">
          <Logo className="h-10 w-10" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              ZIZIYI Office
            </h1>
            <a
              href="https://ziziyi.com/office/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-white px-2.5 py-0.5 text-xs font-medium text-text-secondary shadow-xs transition-colors hover:border-primary/40 hover:text-primary dark:bg-white/[0.05]"
            >
              {m.learn_more()}
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>
          <p className="text-sm leading-relaxed text-text-secondary">
            {m.about_summary()}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="flex flex-col justify-between rounded-2xl border border-border/80 bg-muted/40 p-6 transition-colors hover:border-primary/30 dark:bg-white/[0.03]">
          <div className="space-y-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/80 bg-white text-primary shadow-xs dark:bg-white/[0.05]">
              <Github className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold">{m.open_source()}</h2>
              <p className="text-sm leading-relaxed text-text-secondary">
                {m.open_source_description()}
              </p>
            </div>
          </div>
          <div className="pt-5">
            <a
              href="https://github.com/baotlake/office-website"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              {m.view_on_github()}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-2xl border border-border/80 bg-muted/40 p-6 transition-colors hover:border-primary/30 dark:bg-white/[0.03]">
          <div className="space-y-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/80 bg-white text-primary shadow-xs dark:bg-white/[0.05]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold">
                {m.powered_by_onlyoffice()}
              </h2>
              <p className="text-sm leading-relaxed text-text-secondary">
                {m.onlyoffice_description()}
              </p>
            </div>
          </div>
        </section>
      </div>

      <section className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-muted/40 p-6 sm:flex-row sm:items-start dark:bg-white/[0.03]">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-white text-primary shadow-xs dark:bg-white/[0.05]">
          <Heart className="h-4.5 w-4.5" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold">{m.our_commitment()}</h2>
          <p className="text-sm leading-relaxed text-text-secondary">
            {m.commitment_description()}
          </p>
        </div>
      </section>
    </div>
  );
}
