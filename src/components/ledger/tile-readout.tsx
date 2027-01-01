import { X } from "lucide-react";
import type { ReadoutTone, TileInspection } from "@/lib/sim/tile-inspect";

const TONE_BADGE: Record<ReadoutTone, string> = {
  neutral: "bg-white/10 text-foreground",
  ok: "bg-emerald-500/20 text-emerald-300",
  warn: "bg-amber-500/20 text-amber-200",
  danger: "bg-rose-500/20 text-rose-200",
  accent: "bg-cyan-500/20 text-cyan-200",
};

/**
 * Rich tile readout body used inside both the phone overlay card and the desktop Inspector window.
 */
export function TileReadoutBody({ info }: { info: TileInspection }) {
  return (
    <div className="flex flex-col gap-2.5" data-testid="map-inspect">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{info.title}</p>
          <p className="truncate text-xs text-muted-foreground">{info.subtitle}</p>
        </div>
        {info.badge ? (
          <span
            className={
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold " +
              TONE_BADGE[info.tone]
            }
          >
            {info.badge}
          </span>
        ) : null}
      </div>
      {info.stats.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs">
          {info.stats.map((s) => (
            <div key={s.label} className="min-w-0">
              <dt className="truncate text-[11px] text-muted-foreground">{s.label}</dt>
              <dd className="truncate font-semibold tabular-nums text-foreground">{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {info.note ? <p className="text-xs leading-snug text-muted-foreground">{info.note}</p> : null}
    </div>
  );
}

/** Compact dismissible card for phone viewports. */
export function PhoneTileReadout({
  info,
  onClose,
}: {
  info: TileInspection;
  onClose: () => void;
}) {
  return (
    <div
      className="pointer-events-auto relative rounded-xl border border-white/15 bg-[#0f1620]/95 p-3 shadow-xl backdrop-blur-md"
      role="status"
      aria-label={info.title}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close tile readout"
        data-testid="map-inspect-close"
        className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
      <div className="pr-7">
        <TileReadoutBody info={info} />
      </div>
    </div>
  );
}
