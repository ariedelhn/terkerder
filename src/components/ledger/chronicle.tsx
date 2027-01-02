import { useEffect, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import historianFace from "@/assets/art/advisor-historian.webp";
import {
  formatChronicleExport,
  writeChronicle,
  type Chronicle,
  type ChronicleFile,
  type ChronicleSection,
} from "@/lib/sim/chronicle";
import type { Ledger } from "@/lib/sim/engine";

export function Chronicle({ ledger }: { ledger: Ledger }) {
  const book = writeChronicle(ledger);
  return (
    <section data-nav-target="chronicle" aria-label="Chronicle" className="flex flex-col gap-4" data-testid="chronicle">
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
      <ChronicleExport ledger={ledger} book={book} />
      {book.sections.map((section) => (
        <Era key={section.id} section={section} />
      ))}
    </section>
  );
}

function ChronicleExport({ ledger, book }: { ledger: Ledger; book: Chronicle }) {
  const [canShare, setCanShare] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 4000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const file = formatChronicleExport(ledger, { book });

  async function copyText() {
    try {
      await navigator.clipboard.writeText(file.text);
      setNote("Copied the chronicle.");
    } catch {
      setNote("Could not copy. Try Download instead.");
    }
  }

  function downloadFile() {
    const blob = new Blob([file.text], { type: file.mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNote(`Downloaded ${file.filename}.`);
  }

  async function shareFile() {
    try {
      const payload = await sharePayload(file);
      await navigator.share(payload);
      setNote("Shared the chronicle.");
    } catch (error) {
      if (isAbort(error)) return;
      await copyText();
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="chronicle-export">
      <div className={`grid gap-2 ${canShare ? "grid-cols-3" : "grid-cols-2"}`}>
        <ExportButton testId="chronicle-download" onClick={downloadFile} icon={Download} label="Download" />
        {canShare ? <ExportButton testId="chronicle-share" onClick={() => void shareFile()} icon={Share2} label="Share" /> : null}
        <ExportButton testId="chronicle-copy" onClick={() => void copyText()} icon={Copy} label="Copy" />
      </div>
      {note ? (
        <p
          className="flex items-center gap-1.5 text-sm font-medium text-ok"
          role="status"
          data-testid="chronicle-export-toast"
        >
          <Check className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {note}
        </p>
      ) : null}
    </div>
  );
}

function ExportButton({
  testId,
  onClick,
  icon: Icon,
  label,
}: {
  testId: string;
  onClick: () => void;
  icon: typeof Download;
  label: string;
}) {
  return (
    <button
      type="button"
      className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background text-sm font-semibold"
      onClick={onClick}
      data-testid={testId}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </button>
  );
}

async function sharePayload(file: ChronicleFile): Promise<ShareData> {
  const shared = new File([file.text], file.filename, { type: "text/markdown" });
  if (navigator.canShare?.({ files: [shared] })) {
    return { files: [shared], title: file.title, text: file.title };
  }
  return { title: file.title, text: file.text };
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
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
