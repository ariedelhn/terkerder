import { useEffect, useRef, useState } from "react";
import {
  advance,
  borrow,
  cancelProject,
  openingState,
  prepay,
  randomOilSeed,
  retireOil,
  setResearch,
  cancelMega,
  stageMega,
  stagePower,
  stageService,
  type MegaId,
  setUtilityAutopilot,
  setIndustryAutomationStance,
  setPublicModernization,
  type CharterId,
  type Ledger,
  type Policies,
  type ServiceId,
  type UtilityAutoChoice,
  type PrivateIndustryId,
  type PrivateStance,
  type PublicIndustryId,
  type PublicStance,
} from "@/lib/sim/engine";
import { applyPolicy, markProtestSeen } from "@/lib/sim/engine/actions";
import type { PowerKind, ResearchId } from "@/lib/sim/energy";
import {
  forgetSave,
  loadLedger,
  loadSaves,
  overwriteCity,
  rememberCity,
  saveLedger,
  type CitySave,
} from "@/lib/sim/storage";
import {
  cleanSaveName,
  liveCurrentSave,
  loadCurrentSave,
  overwriteTarget,
  storeCurrentSave,
  type CurrentSave,
} from "@/lib/sim/save-current";
import { isGameOver, protestDispatch, type ProtestDispatch } from "@/lib/sim/events";
import { classifyYearOutcome } from "@/lib/sim/sound-mix";
import {
  playAdvanceStart,
  playYearOutcome,
  setProtestCutsceneTier,
} from "@/lib/sim/sound";
import type { Tab } from "./panels/tabs";

/** Game state and the player's actions: the ledger, loading and auto-saving, the advance timer, save slots and the protest story. */
export function useGame() {
  const [ledger, setLedger] = useState<Ledger>(() => openingState("census", { oilSeed: randomOilSeed() }));
  const [tab, setTab] = useState<Tab | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [saves, setSaves] = useState<CitySave[]>([]);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [namingSave, setNamingSave] = useState(false);
  const [saveLabel, setSaveLabel] = useState("");
  // The named save this running game belongs to (loaded or last saved under a name).
  const [currentSave, setCurrentSaveState] = useState<CurrentSave | null>(null);
  // Slot id waiting for the overwrite confirm in the Save dialog.
  const [overwriteAsk, setOverwriteAsk] = useState<string | null>(null);
  const [pendingLoad, setPendingLoad] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [ready, setReady] = useState(false);
  const [dispatch, setDispatch] = useState<{ year: number; story: ProtestDispatch } | null>(null);
  const [ruinsOpen, setRuinsOpen] = useState(false);
  // Whether a saved city was in storage when the page loaded (read before auto-save writes one).
  const [savedOnLoad, setSavedOnLoad] = useState<boolean | null>(null);
  // Counts new games started from the charter picker, so the intro can react.
  const [newGameCount, setNewGameCount] = useState(0);
  const simTimer = useRef<number | null>(null);
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;
  // The engine keeps running past 0 for tests and balance runs; the game stops here.
  const fallen = isGameOver(ledger);

  useEffect(() => {
    const saved = loadLedger();
    setSavedOnLoad(saved != null);
    if (saved) {
      setLedger(saved);
      const story = protestDispatch(saved);
      if (story) setDispatch({ year: saved.year, story });
    }
    setSaves(loadSaves());
    setCurrentSaveState(loadCurrentSave());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveLedger(ledger);
  }, [ledger, ready]);

  useEffect(() => {
    return () => {
      if (simTimer.current != null) window.clearTimeout(simTimer.current);
    };
  }, []);

  useEffect(() => {
    const tier = dispatch && !simulating && !fallen ? dispatch.story.tier : 0;
    setProtestCutsceneTier(tier);
    return () => setProtestCutsceneTier(0);
  }, [dispatch, simulating, fallen]);

  function dismissProtest() {
    setDispatch(null);
    setLedger((current) => markProtestSeen(current));
  }

  function advanceYear() {
    if (simulating || isGameOver(ledgerRef.current)) return;
    setConfirming(false);
    setSimulating(true);
    setDispatch(null);
    playAdvanceStart();
    simTimer.current = window.setTimeout(() => {
      const prev = ledgerRef.current;
      const next = advance(prev);
      setLedger(next);
      setRuinsOpen(false);
      const story = protestDispatch(next);
      setDispatch(story ? { year: next.year, story } : null);
      setSimulating(false);
      playYearOutcome(classifyYearOutcome(prev, next));
    }, 2000);
  }

  function selectTab(next: Tab) {
    setTab(next);
    requestAnimationFrame(() => {
      const scroller = document.querySelector("main");
      if (scroller instanceof HTMLElement) scroller.scrollTo({ top: 0 });
    });
  }

  function setCurrentSave(next: CurrentSave | null) {
    setCurrentSaveState(next);
    storeCurrentSave(next);
  }

  /** Open the Save dialog with the current save name filled in, if its slot still exists. */
  function openSaveDialog() {
    const stored = loadSaves();
    setSaves(stored);
    const live = liveCurrentSave(stored, currentSave);
    setSaveLabel(live ? live.name : "");
    setOverwriteAsk(null);
    setNamingSave(true);
  }

  function closeSaveDialog() {
    setOverwriteAsk(null);
    setNamingSave(false);
  }

  function changeSaveLabel(next: string) {
    setSaveLabel(next);
    setOverwriteAsk(null);
  }

  function finishSave(label: string, slotId: string | null) {
    setSaveNote(label ? `Saved “${label}”.` : `Saved year ${ledger.year}.`);
    if (label && slotId) setCurrentSave({ id: slotId, name: label });
    else if (!label) setCurrentSave(null);
    setSaveLabel("");
    setOverwriteAsk(null);
    setNamingSave(false);
  }

  function saveCheckpoint() {
    if (simulating) return;
    const label = cleanSaveName(saveLabel);
    const target = overwriteTarget(loadSaves(), label, currentSave);
    if (target) {
      // First press asks; pressing the confirm overwrites that slot.
      if (overwriteAsk !== target.id) {
        setOverwriteAsk(target.id);
        return;
      }
      const result = overwriteCity(target.id, ledger, label);
      setSaves(result.saves);
      if (result.ok) finishSave(label, target.id);
      return;
    }
    const before = new Set(loadSaves().map((slot) => slot.id));
    const result = rememberCity(ledger, saveLabel);
    setSaves(result.saves);
    if (result.full) {
      setNamingSave(false);
      setOverwriteAsk(null);
      setSaveNote("Eight saves already. Delete one to keep this year.");
      setSavesOpen(true);
      return;
    }
    const created = result.saves.find((slot) => !before.has(slot.id));
    finishSave(label, created ? created.id : null);
  }

  function openSaves() {
    setSaves(loadSaves());
    setPendingLoad(null);
    setSavesOpen(true);
  }

  function closeSaves() {
    setSavesOpen(false);
    setPendingLoad(null);
  }

  function setPolicy<K extends keyof Policies>(key: K, value: Policies[K]) {
    setLedger((current) => applyPolicy(current, key, value));
  }

  function stage(id: ServiceId, kind: "crew" | "auto") {
    setLedger((current) => stageService(current, id, kind));
  }
  function stagePowerPlant(kind: PowerKind, mode: "crew" | "auto") {
    setLedger((current) => stagePower(current, kind, mode));
  }
  function stageMegaProject(id: MegaId) {
    if (simulating) return;
    setLedger((current) => stageMega(current, id));
  }
  function cancelMegaProject(id: MegaId) {
    if (simulating) return;
    setLedger((current) => cancelMega(current, id));
  }
  function cancel(projectId: string) {
    if (simulating) return;
    setLedger((current) => cancelProject(current, projectId));
  }

  function retire() {
    setLedger((current) => retireOil(current));
  }
  function takeLoan() {
    setLedger((current) => borrow(current));
  }
  function repayLoan(id: string, amount: number) {
    setLedger((current) => prepay(current, id, amount));
  }
  function pickResearch(id: ResearchId | null) {
    setLedger((current) => setResearch(current, id));
  }
  function setAutopilot(id: ServiceId, choice: UtilityAutoChoice) {
    setLedger((current) => setUtilityAutopilot(current, id, choice));
  }
  function setPrivateStance(id: PrivateIndustryId, stance: PrivateStance) {
    setLedger((current) => setIndustryAutomationStance(current, id, stance));
  }
  function setCivicStance(id: PublicIndustryId, stance: PublicStance) {
    setLedger((current) => setPublicModernization(current, id, stance));
  }

  function startCharter(charter: CharterId) {
    setLedger(openingState(charter, { oilSeed: randomOilSeed() }));
    setDispatch(null);
    setRuinsOpen(false);
    setTab("figures");
    setConfirming(false);
    setCurrentSave(null);
    setNewGameCount((count) => count + 1);
  }

  function loadSlot(slot: CitySave) {
    setLedger(slot.ledger);
    const story = protestDispatch(slot.ledger);
    setDispatch(story ? { year: slot.ledger.year, story } : null);
    setRuinsOpen(false);
    setTab(null);
    setPendingLoad(null);
    setSavesOpen(false);
    setSaveNote(`Loaded year ${slot.year}.`);
    const name = cleanSaveName(slot.note);
    setCurrentSave(name ? { id: slot.id, name } : null);
  }

  function deleteSlot(id: string) {
    setSaves(forgetSave(id));
    if (pendingLoad === id) setPendingLoad(null);
  }

  return {
    ledger,
    tab,
    setTab,
    confirming,
    setConfirming,
    savesOpen,
    saves,
    saveNote,
    namingSave,
    setNamingSave,
    saveLabel,
    setSaveLabel: changeSaveLabel,
    currentSave,
    overwriteAsk,
    setOverwriteAsk,
    openSaveDialog,
    closeSaveDialog,
    pendingLoad,
    setPendingLoad,
    simulating,
    ready,
    dispatch,
    ruinsOpen,
    setRuinsOpen,
    savedOnLoad,
    newGameCount,
    fallen,
    dismissProtest,
    advanceYear,
    selectTab,
    saveCheckpoint,
    openSaves,
    closeSaves,
    setPolicy,
    stage,
    stagePowerPlant,
    stageMegaProject,
    cancelMegaProject,
    cancel,
    retire,
    takeLoan,
    repayLoan,
    pickResearch,
    setPrivateStance,
    setCivicStance,
    setAutopilot,
    startCharter,
    loadSlot,
    deleteSlot,
  };
}

export type Game = ReturnType<typeof useGame>;
