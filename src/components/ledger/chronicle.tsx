import historianFace from "@/assets/art/advisor-historian.webp";
import { writeChronicle, type ChronicleSection } from "@/lib/sim/chronicle";
import type { Ledger } from "@/lib/sim/engine";

export function Chronicle({ ledger }: { ledger: Ledger }) {
  const book = writeChronicle(ledger);
  return (
    <section aria-label="Chronicle" className="flex flex-col gap-4" data-testid="chronicle">
      <h2 className="font-display text-2xl leading-tight">Chronicle</h2>
      <header className="flex items-center gap-3">
        <img
          src={historianFace}
          alt=""
          width={64}
          height={64}
          className="size-16 shrink-0 rounded-xl border border-border object-cover"
        />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{book.historian.name}</p>
          <p className="text-sm text-muted-foreground">{book.historian.role}</p>
        </div>
      </header>
      <p className="text-sm text-muted-foreground" data-testid="chronicle-preface">
        {book.preface}
      </p>
      {book.sections.map((section) => (
        <Era key={section.id} section={section} />
      ))}
    </section>
  );
}

function Era({ section }: { section: ChronicleSection }) {
  return (
    <article className="rounded-xl border border-border bg-card px-4 py-4" data-testid="chronicle-section">
      <h3 className="font-display text-xl leading-tight">{section.title}</h3>
      {section.paragraphs.map((paragraph) => (
        <p key={paragraph} className="mt-3 text-base leading-relaxed">
          {paragraph}
        </p>
      ))}
    </article>
  );
}
