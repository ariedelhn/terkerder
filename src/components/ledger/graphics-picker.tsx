import { GFX_QUALITIES, setGfxQuality, useGfxQuality, type GfxQuality } from "@/components/ledger/iso-quality";
import { useT, type MessageKey } from "@/lib/i18n";
import { playClick } from "@/lib/sim/sound";

/** Graphics quality picker: the first item in the hamburger Menu. */
export function GraphicsPicker({ onPick }: { onPick?: (q: GfxQuality) => void }) {
  const { t } = useT();
  const quality = useGfxQuality();
  return (
    <section
      aria-label={t("gfx.title")}
      className="flex flex-col gap-2 rounded-xl border border-amber-200/35 bg-[#10141c]/80 p-3 shadow"
      data-testid="graphics-picker"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-base font-bold text-foreground">{t("gfx.title")}</span>
        <span className="text-xs font-semibold text-amber-100">{t(("gfx." + quality) as MessageKey)}</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t("gfx.title")}>
        {GFX_QUALITIES.map((q) => {
          const active = quality === q;
          return (
            <button
              key={q}
              type="button"
              aria-pressed={active}
              data-testid={"graphics-" + q}
              className={
                "min-h-12 rounded-lg border text-base font-bold transition-colors " +
                (active
                  ? "border-amber-200/70 bg-amber-300/25 text-amber-50 ring-1 ring-amber-200/40"
                  : "border-white/15 bg-white/5 text-foreground/80 hover:bg-white/10")
              }
              onClick={() => {
                playClick();
                setGfxQuality(q);
                onPick?.(q);
              }}
            >
              {t(("gfx." + q) as MessageKey)}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground" data-testid="graphics-hint">
        {t(("gfx." + quality + "Hint") as MessageKey)}
      </p>
    </section>
  );
}
