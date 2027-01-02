import assert from "node:assert/strict";
import test from "node:test";
import { en } from "./en.ts";
import { es } from "./es.ts";
import { detectLang, tIn, translateSaveNote, stabilityWordLabel, windowTitle } from "./index.ts";

test("every English key has a Spanish translation", () => {
  const missing = Object.keys(en).filter((k) => !(k in es) || !String((es as Record<string, string>)[k]).trim());
  assert.deepEqual(missing, []);
  const extra = Object.keys(es).filter((k) => !(k in en));
  assert.deepEqual(extra, []);
});

test("placeholders match between English and Spanish", () => {
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
  for (const k of Object.keys(en) as (keyof typeof en)[]) {
    assert.equal(ph(es[k]), ph(en[k]), "placeholders differ for " + k);
  }
});

test("t falls back to English when Spanish is missing", () => {
  const key = "advance" as const;
  const saved = es[key];
  try {
    delete (es as Record<string, string>)[key];
    assert.equal(tIn("es", key), en[key]);
  } finally {
    (es as Record<string, string>)[key] = saved;
  }
  assert.equal(tIn("es", "advance"), "Avanzar año");
  assert.equal(tIn("en", "top.year", { n: 112 }), "Year 112");
  assert.equal(tIn("es", "top.year", { n: 112 }), "Año 112");
});

test("language detection: saved choice, then browser language", () => {
  assert.equal(detectLang("es", ["en-US"]), "es");
  assert.equal(detectLang("en", ["es-HN"]), "en");
  assert.equal(detectLang(null, ["es-HN", "en"]), "es");
  assert.equal(detectLang(null, ["ES"]), "es");
  assert.equal(detectLang(null, ["en-US"]), "en");
  assert.equal(detectLang("fr", []), "en");
  assert.equal(detectLang(undefined, undefined), "en");
});

test("display helpers translate known English strings and pass others through", () => {
  assert.equal(stabilityWordLabel("Settled", "es"), "Tranquila");
  assert.equal(stabilityWordLabel("Uneasy", "en"), "Uneasy");
  assert.equal(translateSaveNote("Saved year 12.", "es"), "Se guardó el año 12.");
  assert.equal(translateSaveNote("Loaded year 3.", "es"), "Se cargó el año 3.");
  assert.equal(translateSaveNote("Saved “Boom”.", "es"), "Se guardó “Boom”.");
  assert.equal(translateSaveNote("Something else", "es"), "Something else");
  assert.equal(windowTitle("expenses", "Books", "es"), "Cuentas");
  assert.equal(windowTitle("advisor-chat", "Advisor Chat", "es"), "Chat con asesores");
  assert.equal(windowTitle("unknown", "X", "es"), "X");
});
