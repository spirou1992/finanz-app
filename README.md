# Finanz-Tracker Buchungs-App 📱💶

Kleine PWA (Handy + Tablet) zum schnellen Erfassen von Ausgaben/Einnahmen.
Schreibt **direkt ins private Repo `spirou1992/finanztracker`** in `buchungen-YYYY.csv` – im exakt gleichen Schema wie die Eintragungen über Vibe:

```
Name,Betrag,Auswählen,Datum,Kategorie,Konto   (CRLF, Punkt-Dezimal, ISO-Datum)
```

**Dieses Repo enthält NUR App-Code – keine Finanzdaten.** Die Daten bleiben im privaten `finanztracker`-Repo.

## Setup pro Gerät (einmalig)
1. Eigenen fine-grained Token erstellen (github.com → Settings → Developer settings → Personal access tokens → Fine-grained): Repository access: **nur `finanztracker`**, Permissions: **Contents: Read and write**. Empfehlung: ein Token pro Gerät („Finanz-App Handy", „Finanz-App Tablet") – einzeln widerrufbar.
2. App öffnen (GitHub Pages dieses Repos), Token einmalig eingeben. Er wird nur lokal im Browser gespeichert.

## Funktionen
- Großes Betragsfeld, Kategorie-/Konto-/Art-Auswahl (nur gültige Werte, exakt Vibe-Schema)
- Offline-Modus: Buchungen werden lokal gesammelt und automatisch gesendet, sobald wieder Netz ist (Warteschlange im Header)
- Wochenbudget-Kennzahl live (Lebensmittel + Drogerie + Katzen + Auto laden + Essen gehen, nur DKB, ab Montag) mit Rest vom 250-€-Ziel
- „Heute gebucht"-Übersicht direkt aus der CSV
- Mehrgeräte-sicher: vor jedem Schreiben frischen Dateistand laden (kein Überschreiben fremder Änderungen)
- Jahreswechsel automatisch: bucht in `buchungen-2027.csv` sobald das Datum 2027 ist

## Sicherheit
- Fine-grained Token: nur dieses eine Repo, nur Contents-Schreibrecht. Keine Löschrechte, kein Zugriff auf andere Repos oder Profile.
- Verlust des Geräts → Token auf GitHub widerrufen, fertig.
- Die Commit-Historie im Tracker-Repo zeigt jede App-Buchung (erkennbar an „App:" im Commit) – Manipulation wäre sofort sichtbar.

## Betreiber-Hinweis für Vibe (dauerhaft gültig)
App-Einträge erkennt man an Commit-Messages mit Präfix „App:". Sie durchlaufen dieselbe Validierung wie Vibe-Einträge (Kategorien-/Konto-Whitelist, keine Zukunftsdaten, Dezimalformat). Bei Monats-Imports: App-Buchungen sind schon im Repo und werden beim Abgleich als „vorhanden" erkannt.
