import { setLang, useT, type Lang } from "@/lib/i18n";
import { playClick } from "@/lib/sim/sound";

const OPTIONS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "es", label: "Español" },
];

/** Language picker for the Menu. Switching takes effect immediately. */
export function LanguagePicker() {
  const { t, lang } = useT();
  return (
    <section
      aria-label={t("menu.language")}
      className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#10141c]/70 p-3"
      data-testid="language-picker"
    >
      <span className="text-sm font-semibold text-foreground">{t("menu.language")}</span>
      <div className="flex gap-1.5" role="group" aria-label={t("menu.language")}>
        {OPTIONS.map((opt) => {
          const active = lang === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              lang={opt.id}
              aria-pressed={active}
              data-testid={"language-" + opt.id}
              className={
                "min-h-9 rounded-lg border px-3 text-sm font-semibold transition-colors " +
                (active
                  ? "border-accent/60 bg-accent/25 text-accent"
                  : "border-white/15 bg-white/5 text-muted-foreground hover:text-foreground")
              }
              onClick={() => {
                playClick();
                setLang(opt.id);
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
