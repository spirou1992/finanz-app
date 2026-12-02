/* Finanz-Tracker Buchungs-App
 * Schreibt Buchungen im exakten Vibe-Schema in buchungen-YYYY.csv des privaten Repos spirou1992/finanztracker.
 * Schema: Name,Betrag,Auswählen,Datum,Kategorie,Konto  (CRLF-Zeilenenden, Punkt-Dezimal, ISO-Datum)
 */
"use strict";

const APP_VERSION = "v1.9"; // wird im Header + Netzwerk-Test angezeigt, damit immer klar ist, WELCHER Code laeuft
const REPO_OWNER = "spirou1992";
const REPO_NAME = "finanztracker";
const BRANCH = "main";
const API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`;
const HEADERS_JSON = { "Accept": "application/vnd.github+json" }; // v1.4: X-GitHub-Api-Version entfernt (fehlt in GitHubs CORS-Allow-Headers => Preflight schlaegt fehl => "Failed to fetch")

const KATEGORIEN = [
  "", "Lebensmittel", "Drogerie", "Katzen", "Auto laden", "Essen gehen", "Charlie",
  "Freizeit", "Kleidung", "Technik", "Home", "Onlinekauf", "Versand", "Auto",
  "Parken", "Gesundheit", "Pflege", "Buecher & Medien", "Versicherung", "Rundfunk",
  "Kontoführung", "Urlaub", "Verkehr", "Spende", "Sonstiges", "Sonderausgabe",
];
const KONTEN = ["DKB", "Privat", "Nina"];
const ARTEN = ["Ausgaben", "Einkommen", "Monatliche Ausgaben"];
const KENNZAHL_KATEGORIEN = ["Lebensmittel", "Drogerie", "Katzen", "Auto laden", "Essen gehen"];
const HAEUFIGE_NAMEN = ["Rewe", "Lidl", "Lidl Pay", "Picnic", "Fressnapf", "Edeka", "dm",
  "Aldi", "Nahkauf", "Globus", "Denns Biomarkt", "Amazon", "Kiosk", "Octopus EV",
  "Esso", "Aral", "McDonald's", "Tierarzt", "Apotheke", "Kleinanzeigen"];

const $ = (id) => document.getElementById(id);
const localStorageKey = (k) => "finanzapp:" + k;

function getToken() { return localStorage.getItem(localStorageKey("token")) || ""; }

/* ---------- Schema-Validierung (exakt wie Vibe) ---------- */
function parseBetrag(raw) {
  if (typeof raw !== "string") return null;
  let s = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = parseFloat(s);
  if (!isFinite(n) || n <= 0 || n >= 100000) return null;
  return s; // bereits normalisiert: Punkt-Dezimal, max 2 Nachkommastellen
}
function parseName(raw) {
  let s = String(raw || "").trim().replace(/[,;\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (s.length < 1 || s.length > 60) return null;
  return s;
}
function parseDatum(raw) {
  const s = String(raw || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T12:00:00Z");
  if (isNaN(d.getTime())) return null;
  const heute = new Date(); heute.setHours(23, 59, 59, 999);
  if (d > heute) return null; // keine Zukunfts-Buchungen
  return s;
}
function validateEntry(e) {
  const fehler = [];
  const betrag = parseBetrag(e.betrag); if (betrag === null) fehler.push("Betrag ungültig (Format 279.06 oder 279,06)");
  const name = parseName(e.name); if (name === null) fehler.push("Name ungültig/leer");
  const datum = parseDatum(e.datum); if (datum === null) fehler.push("Datum ungültig");
  if (!ARTEN.includes(e.art)) fehler.push("Art ungültig");
  if (!KONTEN.includes(e.konto)) fehler.push("Konto ungültig");
  if (!KATEGORIEN.includes(e.kategorie)) fehler.push("Kategorie ungültig");
  if (fehler.length) return { ok: false, fehler };
  return { ok: true, zeile: [name, betrag, e.art, datum, e.kategorie, e.konto].join(",") };
}

/* ---------- CSV-Parser (behandelt Anführungszeichen, wie in der Datei vorhanden) ---------- */
function parseCSV(text) {
  const zeilen = [];
  let feld = "", zeile = [], inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else inQuotes = false; }
      else feld += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { zeile.push(feld); feld = ""; }
      else if (c === "\n") { zeile.push(feld.replace(/\r$/, "")); zeilen.push(zeile); zeile = []; feld = ""; }
      else if (c === "\r") { /* ignoriert, CRLF */ }
      else feld += c;
    }
  }
  if (feld.length || zeile.length) { zeile.push(feld.replace(/\r$/, "")); zeilen.push(zeile); }
  return zeilen.filter(z => z.length >= 6);
}

/* ---------- GitHub-API ---------- */
async function fetchMitRetry(url, init) { // v1.5: bei Netzwerk-TypeError (sporadisch auf Mobilgeraeten) 1x wiederholen
  try { return await fetch(url, init); }
  catch (e) { if (e instanceof TypeError) return await fetch(url, init); throw e; }
}
async function ghFetch(path, opts = {}) {
  const token = getToken();
  if (!token) throw new Error("Kein Token gespeichert.");
  const headers = Object.assign({}, HEADERS_JSON, { "Authorization": "Bearer " + token }, opts.headers || {});
  // v1.6: WURZELURSAELLE des "TypeError: Failed to fetch"!! holeCSV/schreibeCSV uebergaben
  // "contents/..." OHNE fuehrenden Slash, API endet ohne Slash => URL wurde
  // ".../finanztrackercontents/buchungen-2026.csv" = invalider Endpunkt => GitHub-Preflight
  // ohne CORS-Header => fetch schlug fehl. Ebene 3 ("/contents/...") war deshalb gruen.
  // Normalisierung hier, damit das kein Call-Pfad je wieder falsch bauen kann:
  if (path.charAt(0) !== "/") path = "/" + path;
  // v1.5: KEIN ?t=Date.now()-Cache-Buster mehr an API-URLs! Er machte jede URL einzigartig
  // => GitHub-CORS-Preflight (OPTIONS) musste jedes Mal neu aufs Netz, und genau der schlug
  // auf dem Geraet fehl (Ebene 3 mit stabiler URL + gecachtem Preflight ging durch).
  // cache:"no-store" ersetzt den Buster: keine HTTP-Cache-Antworten, aber Preflight bleibt gecacht.
  const res = await fetchMitRetry(API + path, { method: opts.method || "GET", headers, cache: "no-store", body: opts.body || undefined });
  if (res.status === 409 || res.status === 422) throw new Error("Konflikt: Datei wurde kurz zuvor geändert. Nochmal versuchen.");
  if (!res.ok) {
    let msg = "GitHub-Fehler " + res.status;
    try { const j = await res.json(); if (j.message) msg += ": " + j.message; } catch (_) {}
    throw new Error(msg);
  }
  return res.json();
}
function b64ToText(b64) {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}
async function holeCSV(jahr) {
  const pfad = `contents/buchungen-${jahr}.csv?ref=${BRANCH}`;
  const j = await ghFetch(pfad);
  const text = j.content ? b64ToText(j.content) : "";
  return { sha: j.sha, zeilen: parseCSV(text), roh: text };
}
async function schreibeCSV(jahr, zeile) {
  const pfad = `contents/buchungen-${jahr}.csv`;
  const j = await ghFetch(pfad + `?ref=${BRANCH}`);
  let text = j.content ? b64ToText(j.content) : "";
  if (text && !text.endsWith("\r\n")) text += "\r\n";
  text += zeile + "\r\n";
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 4096) bin += String.fromCharCode(...bytes.subarray(i, i + 4096));
  const body = {
    message: "App: " + zeile.split(",")[0] + " " + zeile.split(",")[1] + " € (" + zeile.split(",")[3].slice(0, 7) + ")",
    branch: BRANCH,
    sha: j.sha,
    content: btoa(bin),
  };
  await ghFetch(pfad, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return true;
}

/* ---------- Offline-Warteschlange ---------- */
function leseQueue() { try { return JSON.parse(localStorage.getItem(localStorageKey("queue")) || "[]"); } catch (_) { return []; } }
function schreibeQueue(q) { localStorage.setItem(localStorageKey("queue"), JSON.stringify(q)); }
async function syncQueue() {
  const q = leseQueue();
  const rest = [];
  let fehler = null;
  for (const e of q) {
    try {
      const jahr = e.datum.slice(0, 4);
      const v = validateEntry(e);
      if (!v.ok) throw new Error(v.fehler.join("; "));
      await schreibeCSV(jahr, v.zeile);
    } catch (err) { fehler = err.message; rest.push(e); }
  }
  schreibeQueue(rest);
  return { gesendet: q.length - rest.length, offen: rest.length, fehler };
}

/* ---------- Anzeige ---------- */
function aktiveWoche() { // ISO-Woche: Montag 00:00
  const jetzt = new Date();
  const tag = (jetzt.getDay() + 6) % 7;
  const mon = new Date(jetzt); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - tag);
  return mon;
}
function kennzahl(zeilen) {
  const montag = aktiveWoche();
  let sum = 0;
  for (const z of zeilen) {
    if (z[2] !== "Ausgaben" || z[5] !== "DKB") continue;
    if (!KENNZAHL_KATEGORIEN.includes(z[4])) continue;
    const d = new Date(z[3] + "T12:00:00Z");
    if (d >= montag) sum += parseFloat(z[1]);
  }
  return sum;
}
function heuteSumme(zeilen) {
  const heute = new Date(); heute.setHours(0, 0, 0, 0);
  let sum = 0; const items = [];
  for (const z of zeilen) {
    const d = new Date(z[3] + "T12:00:00Z");
    if (d >= heute) { sum += parseFloat(z[1]); items.push(z); }
  }
  return { sum, items };
}
async function refreshStats() {
  try {
    const { zeilen } = await holeCSV(new Date().getFullYear());
    const kw = kennzahl(zeilen);
    const h = heuteSumme(zeilen);
    // v1.9 (Lukas-Wunsch): GROSSE Zahl = was noch uebrig ist, nicht was ausgegeben wurde
    const rest = Math.max(0, 200 - kw); // Basis-Ziel 200 EUR/Woche (Lukas, 02.12.)
    $("kw-summe").textContent = rest.toFixed(2).replace(".", ",") + " €";
    $("kw-rest").textContent = kw.toFixed(2).replace(".", ",") + " €";
    $("kw-status").textContent = kw <= 200 ? "🟢 im Ziel" : kw <= 220 ? "🟡 leicht drüber (220)" : kw <= 250 ? "🟠 deutlich drüber (250)" : "🔴 über Budget";
    $("heute-summe").textContent = h.sum.toFixed(2).replace(".", ",") + " €";
    const ul = $("heute-liste"); ul.innerHTML = "";
    for (const z of h.items.slice(-8).reverse()) {
      const li = document.createElement("li");
      li.textContent = `${z[0]}: ${z[1]} € (${z[4] || "ohne Kat."}, ${z[5]})`;
      ul.appendChild(li);
    }
  } catch (e) {
    const online = navigator.onLine ? "online" : "OFFLINE";
    const typ = (e instanceof TypeError) ? "Netzwerk/CORS-Problem" : "API-Fehler";
    $("status").textContent = "⚠️ " + typ + " (" + online + ") [" + (e.name || "?") + "]: " + e.message;
    $("kw-summe").textContent = "–";
    $("kw-rest").textContent = "–";
    $("kw-status").textContent = "Statistik nicht geladen – Statistik-Aktualisieren-Button unten versuchen";
    $("heute-summe").textContent = "–";
    $("heute-liste").innerHTML = "";
  }
}

/* ---------- UI-Aktionen ---------- */
function sammleEingabe() {
  return {
    betrag: $("betrag").value,
    name: $("name").value,
    art: $("art").value,
    datum: $("datum").value,
    kategorie: $("kategorie").value,
    konto: $("konto").value,
  };
}
function leereForm() { $("betrag").value = ""; $("name").value = ""; $("betrag").focus(); }

async function buchen(direkt) {
  const e = sammleEingabe();
  const v = validateEntry(e);
  if (!v.ok) { $("status").textContent = "❌ " + v.fehler.join("; "); return; }
  if (direkt) {
    try {
      await schreibeCSV(e.datum.slice(0, 4), v.zeile);
      $("status").textContent = "✅ Gebucht & synchronisiert: " + v.zeile;
      leereForm(); await refreshStats();
    } catch (err) { queueHinzu(e); $("status").textContent = "⚠️ Offline gespeichert (" + leseQueue().length + " offen). " + err.message; leereForm(); }
  } else {
    queueHinzu(e);
    $("status").textContent = "💾 Offline gespeichert (" + leseQueue().length + " offen).";
    leereForm();
  }
  zeigeQueue();
}
function queueHinzu(e) { const q = leseQueue(); q.push(e); schreibeQueue(q); }
function zeigeQueue() { $("queue-count").textContent = leseQueue().length; $("queue-count").hidden = leseQueue().length === 0; }

async function syncButton() {
  const r = await syncQueue();
  zeigeQueue();
  $("status").textContent = `🔄 Sync: ${r.gesendet} gesendet, ${r.offen} offen.` + (r.fehler ? " Letzter Fehler: " + r.fehler : "");
  await refreshStats();
}

async function diagnose() {
  const out = [];
  out.push("Gerät " + (navigator.onLine ? "online" : "OFFLINE"));
  try {
    const r = await fetch("https://api.github.com/rate_limit", { headers: { "Accept": "application/vnd.github+json" } });
    out.push("api.github.com erreichbar (HTTP " + r.status + ")");
  } catch (e) { out.push("api.github.com NICHT erreichbar: " + e.message); }
  out.push("Token gespeichert: " + (getToken() ? "ja" : "nein"));
  return out.join(" | ");
}

async function netzwerkTest() {
  // v1.7: Die Varianten 3/4/5 nutzen alle DIESELBE URL und dieselben Header.
  // Faellt nur eine davon durch, sehen wir exakt, welchen Unterschied das Geraet nicht vertraegt.
  const erg = [];
  const stackVon = (e) => { let s = ""; try { s = String((e && e.stack) || "").split("\n").slice(0, 3).join(" | "); } catch (_) {} return s ? " STACK: " + s : ""; };
  try {
    await fetch("./manifest.webmanifest?t=" + Date.now());
    erg.push("1) Website (github.io): OK");
  } catch (e) { erg.push("1) Website: FEHLER " + e.message + stackVon(e)); }
  try {
    const r = await fetch("https://api.github.com/rate_limit");
    erg.push("2) api.github.com (ohne Token): HTTP " + r.status);
  } catch (e) { erg.push("2) api ohne Token: FEHLER [" + (e.name || "?") + "] " + e.message + stackVon(e)); }
  const url = API + "/contents/buchungen-" + new Date().getFullYear() + ".csv?ref=" + BRANCH;
  const hdr = { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + getToken() };
  try {
    const r = await fetch(url, { headers: hdr });
    erg.push("3) Plain fetch: HTTP " + r.status + (r.ok ? " = OK" : " = FEHLER"));
  } catch (e) { erg.push("3) Plain fetch: FEHLER [" + (e.name || "?") + "] " + e.message + stackVon(e)); }
  try {
    const r = await fetch(url, { method: "GET", headers: hdr, cache: "no-store", body: undefined });
    erg.push("4) Plain fetch + cache:no-store: HTTP " + r.status + (r.ok ? " = OK" : " = FEHLER"));
  } catch (e) { erg.push("4) + cache:no-store: FEHLER [" + (e.name || "?") + "] " + e.message + stackVon(e)); }
  try {
    const { zeilen } = await holeCSV(new Date().getFullYear());
    erg.push("5) holeCSV/ghFetch komplett (" + APP_VERSION + "-Diagnose): OK, " + zeilen.length + " Zeilen geladen");
  } catch (e) { erg.push("5) holeCSV/ghFetch: FEHLER [" + (e.name || "?") + "] " + e.message + stackVon(e)); }
  const text = "🔍 " + APP_VERSION + ": " + erg.join("  ||  ");
  $("status").textContent = text;
  alert(text);
  return text;
}

async function appCacheZuruecksetzen() { // v1.7: haelt alte Versionen/Worker vom Geraet fern
  try {
    if ("caches" in window) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
    if ("serviceWorker" in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); }
    $("status").textContent = "🧹 Cache & Service-Worker gelöscht – App startet neu …";
    setTimeout(() => location.reload(), 600);
  } catch (e) { $("status").textContent = "⚠️ Zurücksetzen fehlgeschlagen: " + e.message; }
}

async function tokenSpeichern() {
  const t = $("token-input").value.trim();
  if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(t)) { $("token-status").textContent = "❌ Sieht nicht nach einem fine-grained Token aus (github_pat_...)."; return; }
  localStorage.setItem(localStorageKey("token"), t);
  $("token-input").value = "";
  try {
    await ghFetch(`/contents/buchungen-${new Date().getFullYear()}.csv?ref=${BRANCH}`);
    zeigeApp();
  } catch (e) { $("token-status").textContent = "❌ " + e.message; }
}
function tokenLoeschen() { localStorage.removeItem(localStorageKey("token")); location.reload(); }
function zeigeApp() { $("setup").hidden = true; $("app").hidden = false; zeigeQueue(); refreshStats(); }

/* ---------- Start ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  // Formular vorbefüllen
  $("datum").value = new Date().toISOString().slice(0, 10);
  const dl = $("name-vorschlaege");
  HAEUFIGE_NAMEN.forEach(n => { const o = document.createElement("option"); o.value = n; dl.appendChild(o); });
  KATEGORIEN.forEach(k => { const o = document.createElement("option"); o.value = k; o.textContent = k === "" ? "(ohne Kategorie)" : k; $("kategorie").appendChild(o); });
  KONTEN.forEach(k => { const o = document.createElement("option"); o.value = k; o.textContent = k; $("konto").appendChild(o); });
  ARTEN.forEach(a => { const o = document.createElement("option"); o.value = a; o.textContent = a; $("art").appendChild(o); });

  $("btn-buchen").addEventListener("click", () => buchen(true));
  $("btn-offline").addEventListener("click", () => buchen(false));
  $("btn-sync").addEventListener("click", syncButton);
  $("btn-token-save").addEventListener("click", tokenSpeichern);
  $("btn-token-del").addEventListener("click", tokenLoeschen);
  $("btn-refresh").addEventListener("click", async () => { $("status").textContent = "Lade Statistik …"; await refreshStats(); });
  $("btn-netztest").addEventListener("click", netzwerkTest);
  $("btn-reset").addEventListener("click", appCacheZuruecksetzen);
  $("app-version").textContent = APP_VERSION;
  $("betrag").addEventListener("keydown", (ev) => { if (ev.key === "Enter") $("name").focus(); });
  $("name").addEventListener("keydown", (ev) => { if (ev.key === "Enter") buchen(true); });
  window.addEventListener("online", () => syncButton());
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("app").hidden && leseQueue().length) syncButton(); });

  zeigeQueue();
  if (getToken()) zeigeApp(); else $("setup").hidden = false;
  $("status").textContent = "Diagnose: " + await diagnose().catch(e => "Diagnose fehlgeschlagen: " + e.message);

  // Service Worker registrieren (Voraussetzung für App-Installation + Offline-Shell)
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
});
