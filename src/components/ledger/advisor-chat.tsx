import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MessageSquare,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { AdvisorId } from "@/lib/sim/advisors";
import type { Ledger } from "@/lib/sim/engine";
import {
  ADVISOR_ORDER,
  ADVISOR_PERSONAS,
  GEMINI_MODEL,
  XAI_MODEL,
  activeModelName,
  clearAdvisorChat,
  defaultRateLimiter,
  forgetApiKey,
  hasActiveAiKey,
  loadAiConfig,
  loadAdvisorChat,
  loadApiKey,
  maskApiKey,
  providerDisplayName,
  saveAiConfig,
  saveAdvisorChat,
  saveApiKey,
  streamAdvisorReply,
  testProviderKey,
  validateCustomBaseUrl,
  type AiProviderConfig,
  type AiProviderId,
  type ChatMessage,
} from "@/lib/sim/advisor-ai";
import { playClick } from "@/lib/sim/sound";
import { useT } from "@/lib/i18n";
import { MarkdownText } from "@/lib/sim/chat-markdown";
import type { NavTargetId } from "@/lib/sim/nav-targets";
import { enforceAdvisorLane } from "@/lib/sim/advisor-lanes";
import stabilityFace from "@/assets/art/advisor-stability.webp";
import urbanFace from "@/assets/art/advisor-urban.webp";
import robotFace from "@/assets/art/advisor-robot.webp";
import energyFace from "@/assets/art/advisor-energy.webp";
import treasuryFace from "@/assets/art/advisor-treasury.webp";
import historianFace from "@/assets/art/advisor-historian.webp";

export const ADVISOR_FACE: Record<AdvisorId, string> = {
  stability: stabilityFace,
  urban: urbanFace,
  robot: robotFace,
  energy: energyFace,
  treasury: treasuryFace,
  historian: historianFace,
};

let pendingReferral: { advisorId: AdvisorId; text: string; nonce: number } | null = null;

export const BOLT_ONBOARDING_LINE =
  "Hey! Want to make the advisors, and me, smarter? Click here and I'll show you step by step how to get a free API key.";

export function BoltKeyGuideModal({
  onClose,
  onKeyChanged,
}: {
  onClose: () => void;
  onKeyChanged: () => void;
}) {
  const { t } = useT();
  const initialConfig = loadAiConfig();
  const [mode, setMode] = useState<"gemini" | "other">(
    initialConfig.provider === "gemini" ? "gemini" : "other",
  );
  const [otherProvider, setOtherProvider] = useState<"xai" | "openai-compatible">(
    initialConfig.provider === "openai-compatible" ? "openai-compatible" : "xai",
  );
  const activeProvider: AiProviderId = mode === "gemini" ? "gemini" : otherProvider;

  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [xaiModel, setXaiModel] = useState(initialConfig.xaiModel ?? XAI_MODEL);
  const [customBaseUrl, setCustomBaseUrl] = useState(initialConfig.customBaseUrl ?? "");
  const [customModel, setCustomModel] = useState(initialConfig.customModel ?? "");

  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedTick, setSavedTick] = useState(0);

  const savedKeyForProvider = loadApiKey(activeProvider);
  const currentConfig: AiProviderConfig =
    activeProvider === "gemini"
      ? { provider: "gemini" }
      : activeProvider === "xai"
        ? { provider: "xai", xaiModel: xaiModel.trim() || XAI_MODEL }
        : {
            provider: "openai-compatible",
            customBaseUrl: customBaseUrl.trim(),
            customModel: customModel.trim(),
          };

  // Re-read savedKey when savedTick changes
  void savedTick;

  async function handleTestAndSave() {
    playClick();
    const candidateKey = keyInput.trim() || savedKeyForProvider;
    if (!candidateKey) {
      setStatus({ ok: false, text: t("key.errEmpty") });
      return;
    }
    if (activeProvider === "openai-compatible") {
      if (!validateCustomBaseUrl(customBaseUrl)) {
        setStatus({
          ok: false,
          text: t("key.errUrl"),
        });
        return;
      }
      if (!customModel.trim()) {
        setStatus({ ok: false, text: t("key.errModel") });
        return;
      }
    }

    setTesting(true);
    setStatus(null);
    const result = await testProviderKey(currentConfig, candidateKey);
    setTesting(false);

    if (result.ok) {
      saveAiConfig(currentConfig);
      saveApiKey(candidateKey, activeProvider);
      setKeyInput("");
      setSavedTick((v) => v + 1);
      setStatus({ ok: true, text: result.message });
      onKeyChanged();
    } else {
      setStatus({ ok: false, text: result.message });
    }
  }

  function handleForgetKey() {
    playClick();
    forgetApiKey(activeProvider);
    setKeyInput("");
    setSavedTick((v) => v + 1);
    setStatus({
      ok: true,
      text: `Forgot your ${providerDisplayName(activeProvider)} key from this browser.`,
    });
    onKeyChanged();
  }

  return (
    <div
      className="safe-top safe-bottom fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-[#0b0e14]/88 px-3 py-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bolt-key-guide-title"
      data-testid="bolt-key-guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rise flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-[#151b25] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <img
            src={robotFace}
            alt=""
            width={44}
            height={44}
            className="size-11 shrink-0 rounded-xl border border-border object-cover"
          />
          <div className="min-w-0 flex-1">
            <h2 id="bolt-key-guide-title" className="text-lg font-semibold">
              {t("key.title")}
            </h2>
            <p className="text-xs text-muted-foreground">
              B0-LT &ldquo;Bolt&rdquo; · Bring your own key (stays in this browser only)
            </p>
          </div>
          <button
            type="button"
            className="flex size-10 items-center justify-center rounded-xl border border-white/15 bg-white/5"
            aria-label={t("key.close")}
            data-testid="bolt-key-guide-close"
            onClick={onClose}
          >
            <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">
          <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={t("key.providerChoice")}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "gemini"}
              data-testid="provider-tab-gemini"
              className={
                "rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors " +
                (mode === "gemini"
                  ? "border-accent/70 bg-accent/20 text-accent"
                  : "border-white/10 bg-[#10141c]/60 text-muted-foreground hover:text-foreground")
              }
              onClick={() => {
                playClick();
                setMode("gemini");
                setStatus(null);
              }}
            >
              {t("key.freeGemini")}
              <span className="block text-xs font-normal text-muted-foreground">
                {t("key.freeGeminiSub")}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "other"}
              data-testid="provider-tab-other"
              className={
                "rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors " +
                (mode === "other"
                  ? "border-accent/70 bg-accent/20 text-accent"
                  : "border-white/10 bg-[#10141c]/60 text-muted-foreground hover:text-foreground")
              }
              onClick={() => {
                playClick();
                setMode("other");
                setStatus(null);
              }}
            >
              {t("key.other")}
              <span className="block text-xs font-normal text-muted-foreground">
                {t("key.otherSub")}
              </span>
            </button>
          </div>

          {mode === "gemini" ? (
            <div className="rounded-xl border border-white/10 bg-[#10141c]/70 p-3.5">
              <p className="text-sm font-semibold text-foreground">
                {t("key.steps")}
              </p>
              <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
                <li>
                  {t("key.step1")}{" "}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-accent underline underline-offset-2"
                  >
                    Google AI Studio
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </li>
                <li>{t("key.step2")}</li>
                <li>
                  {t("key.step3a")} <strong className="text-foreground">Create API key</strong> {t("key.step3b")}
                </li>
                <li>{t("key.step4")}</li>
              </ol>
              <p className="mt-2.5 text-xs text-muted-foreground">
                {t("key.freeNote1")} <span className="font-mono text-foreground">{GEMINI_MODEL}</span> on Google&rsquo;s
                free tier. Free within Google&rsquo;s daily limits.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#10141c]/70 p-3.5">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">{t("key.provider")}</span>
                <select
                  value={otherProvider}
                  data-testid="other-provider-select"
                  onChange={(e) => {
                    setOtherProvider(e.target.value as "xai" | "openai-compatible");
                    setStatus(null);
                  }}
                  className="min-h-11 rounded-xl border border-white/15 bg-[#151b25] px-3 text-sm text-foreground"
                >
                  <option value="xai">xAI Grok (api.x.ai)</option>
                  <option value="openai-compatible">{t("key.openaiCompat")}</option>
                </select>
              </label>

              {otherProvider === "xai" ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    Get a key from{" "}
                    <a
                      href="https://console.x.ai/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent underline underline-offset-2"
                    >
                      console.x.ai
                      <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                    . Calls <span className="font-mono text-foreground">https://api.x.ai/v1</span>{" "}
                    directly from your browser.
                  </p>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-muted-foreground">{t("key.model")}</span>
                    <input
                      type="text"
                      value={xaiModel}
                      onChange={(e) => setXaiModel(e.target.value)}
                      placeholder={XAI_MODEL}
                      data-testid="xai-model-input"
                      className="min-h-10 rounded-xl border border-white/15 bg-[#151b25] px-3 font-mono text-xs text-foreground"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-muted-foreground">
                      Base URL (HTTPS, or http://localhost for local models)
                    </span>
                    <input
                      type="url"
                      value={customBaseUrl}
                      onChange={(e) => setCustomBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      data-testid="custom-url-input"
                      className="min-h-10 rounded-xl border border-white/15 bg-[#151b25] px-3 font-mono text-xs text-foreground"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-muted-foreground">{t("key.modelName")}</span>
                    <input
                      type="text"
                      value={customModel}
                      onChange={(e) => setCustomModel(e.target.value)}
                      placeholder="gpt-4o-mini"
                      data-testid="custom-model-input"
                      className="min-h-10 rounded-xl border border-white/15 bg-[#151b25] px-3 font-mono text-xs text-foreground"
                    />
                  </label>
                </>
              )}
            </div>
          )}

          {savedKeyForProvider ? (
            <div
              className="flex items-center justify-between gap-2 rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-xs"
              data-testid="saved-key-badge"
            >
              <span className="flex items-center gap-1.5 text-ok">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                Saved key: <span className="font-mono font-semibold">{maskApiKey(savedKeyForProvider)}</span>
              </span>
              <button
                type="button"
                className="rounded-lg border border-danger/40 bg-danger/15 px-2.5 py-1 font-semibold text-danger hover:bg-danger/25"
                data-testid="forget-ai-key"
                onClick={handleForgetKey}
              >
                Forget key
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ai-key-input" className="text-sm font-semibold">
              {savedKeyForProvider ? t("key.replace") : t("key.paste")}
            </label>
            <div className="flex gap-2">
              <input
                id="ai-key-input"
                type={showKey ? "text" : "password"}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={
                  activeProvider === "gemini"
                    ? "AIza..."
                    : activeProvider === "xai"
                      ? "xai-..."
                      : t("key.pastePlaceholder")
                }
                autoComplete="off"
                spellCheck={false}
                data-testid="ai-key-input"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-[#10141c] px-3 font-mono text-sm text-foreground"
              />
              <button
                type="button"
                className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#10141c] text-muted-foreground hover:text-foreground"
                aria-label={showKey ? t("key.hide") : t("key.show")}
                onClick={() => setShowKey((s) => !s)}
              >
                {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {status ? (
            <p
              role="status"
              data-testid="ai-key-status"
              className={
                "rounded-xl border px-3 py-2 text-sm " +
                (status.ok
                  ? "border-ok/40 bg-ok/10 text-ok"
                  : "border-danger/40 bg-danger/10 text-danger")
              }
            >
              {status.text}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-[11px] leading-snug text-muted-foreground">
              Your key stays in this browser&rsquo;s localStorage only — never in your save file,
              exports, or URLs, and only sent to {providerDisplayName(activeProvider)}.
            </p>
            <button
              type="button"
              disabled={testing}
              data-testid="test-and-save-key"
              className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground disabled:opacity-60"
              onClick={handleTestAndSave}
            >
              <KeyRound className="size-4" aria-hidden="true" />
              {testing ? t("key.testing") : t("key.testSave")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BoltClippyPopup({
  hasKey,
  tipText,
  onPrimary,
  onSnooze,
  onDismissForever,
}: {
  hasKey: boolean;
  tipText?: string;
  onPrimary: () => void;
  onSnooze: () => void;
  onDismissForever: () => void;
}) {
  const { t } = useT();
  return (
    <aside
      aria-label={t("bolt.tip")}
      data-testid="bolt-clippy"
      className="rise pointer-events-auto fixed right-3 bottom-[84px] z-[650] flex max-w-[330px] items-end gap-2.5 sm:right-4 sm:bottom-[156px]"
    >
      <div className="relative rounded-2xl border border-accent/45 bg-[#151b25]/96 p-3 shadow-2xl backdrop-blur-md">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold tracking-wide text-accent uppercase">
            B0-LT &ldquo;Bolt&rdquo;
          </p>
          <button
            type="button"
            aria-label={t("bolt.hide")}
            data-testid="bolt-clippy-close"
            className="flex size-6 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/10 hover:text-foreground"
            onClick={onSnooze}
          >
            <X className="size-3.5" />
          </button>
        </div>
        <p className="mt-1 text-sm leading-snug text-foreground">
          {hasKey ? tipText || t("bolt.tipDefault") : t("bolt.onboarding")}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="bolt-clippy-primary"
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground"
            onClick={onPrimary}
          >
            {hasKey ? t("bolt.askBolt") : t("bolt.showMe")}
          </button>
          <button
            type="button"
            data-testid="bolt-clippy-snooze"
            className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            onClick={onSnooze}
          >
            Not now
          </button>
          {!hasKey ? (
            <button
              type="button"
              data-testid="bolt-clippy-never"
              className="ml-auto text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
              onClick={onDismissForever}
            >
              Don&rsquo;t ask again
            </button>
          ) : null}
        </div>
      </div>
      <img
        src={robotFace}
        alt="Bolt"
        width={56}
        height={56}
        className="size-14 shrink-0 rounded-2xl border-2 border-accent/60 bg-[#151b25] object-cover shadow-xl"
      />
    </aside>
  );
}

export function AdvisorChatPanel({
  advisorId,
  ledger,
  aiVersion,
  onSelectAdvisor,
  onOpenKeyGuide,
  onNavigate,
  referralDraft,
}: {
  advisorId: AdvisorId;
  ledger: Ledger;
  aiVersion: number;
  onSelectAdvisor: (id: AdvisorId) => void;
  onOpenKeyGuide: () => void;
  onNavigate?: (id: NavTargetId) => void;
  /** Question carried over from a colleague referral, pre-filled once. */
  referralDraft?: { advisorId: AdvisorId; text: string; nonce: number } | null;
}) {
  const { t } = useT();
  void aiVersion;
  const persona = ADVISOR_PERSONAS[advisorId];
  const config = loadAiConfig();
  const apiKey = loadApiKey(config.provider);
  const keyReady = hasActiveAiKey();

  const [messages, setMessages] = useState<ChatMessage[]>(() => loadAdvisorChat(advisorId));
  const [input, setInput] = useState("");
  const lastQuestionRef = useRef("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Auto-scroll only while the reader is already near the bottom.
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamText("");
    setError(null);
    stickToBottomRef.current = true;
    setMessages(loadAdvisorChat(advisorId));
  }, [advisorId]);

  useEffect(() => {
    if (referralDraft && referralDraft.advisorId === advisorId && referralDraft.text) {
      setInput(referralDraft.text);
    }
  }, [referralDraft, advisorId]);

  useEffect(() => {
    if (pendingReferral && pendingReferral.advisorId === advisorId) {
      if (pendingReferral.text) setInput(pendingReferral.text);
      pendingReferral = null;
    }
  }, [advisorId]);

  // Scroll only the message list (never the window around it) and only when
  // the reader has not scrolled up to re-read earlier replies.
  useEffect(() => {
    const el = listRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, streamText, error, streaming]);

  function handleListScroll() {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 48;
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleClear() {
    playClick();
    abortRef.current?.abort();
    clearAdvisorChat(advisorId);
    setMessages([]);
    setStreamText("");
    stickToBottomRef.current = true;
    setError(null);
    setStreaming(false);
  }

  async function sendQuestion(questionRaw: string) {
    const question = questionRaw.trim();
    if (!question || streaming) return;
    if (!keyReady) {
      onOpenKeyGuide();
      return;
    }

    if (!defaultRateLimiter.canRequest()) {
      const waitSec = Math.ceil(defaultRateLimiter.remainingMs() / 1000);
      setError(`Hold on ${waitSec}s before sending the next question.`);
      return;
    }

    playClick();
    defaultRateLimiter.recordRequest();
    setError(null);
    setInput("");
    lastQuestionRef.current = question;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: question,
      at: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    saveAdvisorChat(advisorId, nextHistory);

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamText("");

    try {
      const reply = await streamAdvisorReply({
        config,
        apiKey,
        advisorId,
        ledger,
        history: messages,
        userMessage: question,
        signal: controller.signal,
        onChunk: (_delta, full) => {
          setStreamText(full);
        },
      });
      const finalText = reply || "(No response returned.)";
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "assistant",
        text: finalText,
        at: Date.now(),
      };
      const updated = [...nextHistory, assistantMsg];
      setMessages(updated);
      saveAdvisorChat(advisorId, updated);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        if (streamText.trim()) {
          const partialMsg: ChatMessage = {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: streamText.trim(),
            at: Date.now(),
          };
          const updated = [...nextHistory, partialMsg];
          setMessages(updated);
          saveAdvisorChat(advisorId, updated);
        }
      } else {
        setError(err instanceof Error ? err.message : t("chat.noReply"));
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStreamText("");
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden" data-testid="advisor-chat-panel">
      {/* Frozen header: advisor pills + face/name card stay put while messages scroll. */}
      <div
        className="flex shrink-0 flex-col gap-2.5 bg-[#0c1218] pb-0.5"
        data-testid="chat-frozen-header"
      >
      {/* Advisor switcher pills */}
      <div
        className="flex shrink-0 flex-wrap items-center gap-1 pb-0.5"
        role="tablist"
        aria-label={t("chat.chooseAdvisor")}
      >
        {ADVISOR_ORDER.map((id) => {
          const p = ADVISOR_PERSONAS[id];
          const active = id === advisorId;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={"chat-switch-" + id}
              className={
                "flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors " +
                (active
                  ? "border-accent/70 bg-accent/20 text-accent"
                  : "border-white/10 bg-white/5 text-muted-foreground hover:text-foreground")
              }
              onClick={() => {
                playClick();
                onSelectAdvisor(id);
              }}
            >
              <img
                src={ADVISOR_FACE[id]}
                alt=""
                width={18}
                height={18}
                className="size-4 rounded-full object-cover"
              />
              {p.shortName}
            </button>
          );
        })}
      </div>

      {/* Header bar */}
      <div className="flex shrink-0 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
        <img
          src={ADVISOR_FACE[advisorId]}
          alt=""
          width={44}
          height={44}
          className="size-11 shrink-0 rounded-xl border border-border object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold" data-testid="chat-advisor-name">
            {persona.name}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {persona.role} · {t("chat.year", { n: ledger.year })}
            {keyReady ? ` · ${providerDisplayName(config.provider)} (${activeModelName(config)})` : ""}
          </p>
        </div>
        <button
          type="button"
          title={t("chat.keySettings")}
          aria-label={t("chat.keySettings")}
          data-testid="chat-key-settings"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground"
          onClick={() => {
            playClick();
            onOpenKeyGuide();
          }}
        >
          <KeyRound className="size-4" />
        </button>
        {messages.length > 0 ? (
          <button
            type="button"
            title={t("chat.clear")}
            aria-label={t("chat.clear")}
            data-testid="chat-clear"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-muted-foreground hover:text-danger"
            onClick={handleClear}
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>

      </div>

      {!keyReady ? (
        <div
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-accent/35 bg-[#10141c]/80 p-5 text-center"
          data-testid="chat-no-key-prompt"
        >
          <img
            src={robotFace}
            alt="Bolt"
            width={64}
            height={64}
            className="size-16 rounded-2xl border border-accent/50 object-cover"
          />
          <p className="max-w-xs text-sm text-foreground">{t("bolt.onboarding")}</p>
          <button
            type="button"
            data-testid="chat-setup-key-btn"
            className="flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground"
            onClick={() => {
              playClick();
              onOpenKeyGuide();
            }}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {t("chat.showKeyGuide")}
          </button>
        </div>
      ) : (
        <>
          {/* Messages */}
          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-xl border border-white/10 bg-[#0d1219]/70 p-3"
            data-testid="chat-messages"
          >
            {messages.length === 0 && !streaming ? (
              <div className="flex flex-col gap-2.5">
                <p className="text-sm text-muted-foreground">
                  Ask {persona.shortName} anything about your year-{ledger.year} ledger. Pick a
                  starter or type your own question (English or Español):
                </p>
                <div className="flex flex-wrap gap-1.5" data-testid="chat-starters">
                  {persona.starters.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="rounded-xl border border-white/15 bg-card px-3 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:border-accent/60 hover:bg-accent/10"
                      onClick={() => sendQuestion(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m) => (
              <div
                key={m.id}
                data-testid={m.role === "user" ? "chat-msg-user" : "chat-msg-assistant"}
                className={
                  "max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap " +
                  (m.role === "user"
                    ? "self-end bg-accent/20 text-foreground border border-accent/35"
                    : "self-start bg-card text-foreground border border-white/10")
                }
              >
                {m.role === "assistant" ? (
                  <MarkdownText
                    text={enforceAdvisorLane(advisorId, m.text)}
                    onNavigate={onNavigate}
                    advisorFaces={ADVISOR_FACE}
                    onAskAdvisor={(id) => {
                      if (id === advisorId) return;
                      playClick();
                      const idx = messages.indexOf(m);
                      let q = "";
                      for (let k = idx - 1; k >= 0; k--) {
                        if (messages[k]?.role === "user") {
                          q = messages[k]!.text;
                          break;
                        }
                      }
                      pendingReferral = { advisorId: id, text: q || lastQuestionRef.current, nonce: Date.now() };
                      onSelectAdvisor(id);
                    }}
                  />
                ) : (
                  m.text
                )}
              </div>
            ))}

            {streaming ? (
              <div
                data-testid="chat-streaming"
                className="max-w-[90%] self-start rounded-2xl border border-accent/30 bg-card px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground"
              >
                {streamText ? (
                  <MarkdownText text={enforceAdvisorLane(advisorId, streamText)} onNavigate={onNavigate} advisorFaces={ADVISOR_FACE} />
                ) : (
                  t("chat.reading", { name: persona.shortName })
                )}
              </div>
            ) : null}

            {error ? (
              <p
                role="alert"
                data-testid="chat-error"
                className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                {error}
              </p>
            ) : null}

          </div>

          {/* Input bar */}
          <form
            className="flex shrink-0 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendQuestion(input);
                }
              }}
              placeholder={t("chat.placeholder", { name: persona.shortName })}
              disabled={streaming}
              data-testid="chat-input"
              className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-white/15 bg-[#10141c] px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground"
            />
            {streaming ? (
              <button
                type="button"
                data-testid="chat-stop"
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-danger/50 bg-danger/20 px-3.5 text-sm font-semibold text-danger"
                onClick={handleStop}
              >
                <Square className="size-3.5 fill-current" aria-hidden="true" />
                {t("chat.stop")}
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                data-testid="chat-send"
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-semibold text-accent-foreground disabled:opacity-50"
              >
                <Send className="size-4" aria-hidden="true" />
                {t("chat.ask")}
              </button>
            )}
          </form>
        </>
      )}
    </div>
  );
}

export function AskAdvisorButton({
  advisorId,
  hasKey,
  onClick,
}: {
  advisorId: AdvisorId;
  hasKey: boolean;
  onClick: () => void;
}) {
  const { t } = useT();
  const persona = ADVISOR_PERSONAS[advisorId];
  return (
    <button
      type="button"
      data-testid={"ask-advisor-" + advisorId}
      className={
        "mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors " +
        (hasKey
          ? "border-accent/45 bg-accent/15 text-accent hover:bg-accent/25"
          : "border-white/15 bg-background text-foreground hover:border-accent/40")
      }
      onClick={() => {
        playClick();
        onClick();
      }}
    >
      <MessageSquare className="size-4" strokeWidth={1.75} aria-hidden="true" />
      {t("chat.askName", { name: persona.shortName })}
    </button>
  );
}
