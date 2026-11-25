<p align="center">
  <img src="public/app-icon.png" alt="Personal Chess Analyzer Icon" width="84" height="84" />
</p>

<h1 align="center">Personal Chess Analyzer</h1>

<p align="center">
  Lokale Desktop- und Android-App zur Analyse eigener Schachpartien mit Stockfish, Spaced-Repetition-Fehlerkarten, Eröffnungstraining und optionaler KI-Zugerklärung.
</p>

---

## Screenshots

| Partie Review & Top-Varianten | KI-Zugerklärung (Desktop) |
| :---: | :---: |
| ![Partie Review](docs/screenshots/partie-review.png) | ![KI-Zugerklärung](docs/screenshots/ki-erklaerung.png) |

| Fehlerkarten (Spaced Repetition) | Fehler-Diagnostik & Muster |
| :---: | :---: |
| ![Fehlerkarten](docs/screenshots/fehlerkarten.png) | ![Fehler-Diagnostik](docs/screenshots/diagnostik.png) |

---

## Funktionen im Überblick

- **Partieanalyse mit Stockfish**
  - Multi-PV-Top-3-Varianten, Live-Eval-Bar, Bewertungs-Verlaufsgrafik und Zugklassifizierung (*Brillant*, *Großartig*, *Bestzug*, *Ungenauigkeit*, *Fehler*, *Patzer*, *Verpasst*).
  - Bestzug- und Bedrohungspfeile direkt auf dem Brett sowie interaktiver Varianten-Explorer für eigene Alternativen.
  - Klare Anzeige, welche Seite am Zug ist, inklusive geschlagener Figuren und Materialbilanz.

- **KI-Zugerklärung (optional, nur Desktop)**
  - Dedizierte Erklärungsansicht über die lokale Antigravity CLI (`agy`) mit wählbarem Modell (**Gemini 4 Hydrogen High/Extra High** oder **Gemini 4 Neon**).
  - Lokaler MCP-Server (`chess-engine`), über den die KI bei Bedarf gezielt Stellungsfakten (`inspect_position`), Varianten (`evaluate_position`) oder Kandidatenzüge (`compare_moves`) gegen die eigene Stockfish-Engine prüfen kann.
  - Antworten sind praxisnah auf Hobbyspieler ausgerichtet (übertragbare Faustregeln statt endloser Computervarianten). Während man am Brett mit den Pfeiltasten vor- und zurückgeht, bleibt der KI-Chat erhalten.

- **Fehlerkarten (Spaced Repetition)**
  - Extrahiert eigene Ungenauigkeiten, Fehler und verpasste Chancen automatisch in ein Lern-Deck mit einstellbaren Wiederholungsabständen.
  - Zeigt klare Einordnung (*Mattchance*, *Taktik*, *Abwehr*, *Stellung*) und Spielsituation vor der Zugabgabe.
  - Nach einem falschen Zug läuft nichts automatisch weiter: Der gegnerische Konterzug wird per orangenem Pfeil visualisiert, sodass du in Ruhe vergleichen und manuell einen zweiten Versuch starten kannst.

- **Eröffnungstrainer & Fehler-Diagnostik**
  - Eröffnungsbuch-Abgleich, Antworttraining für häufig gespielte Eröffnungen und Auswertung typischer Fehler-Motive nach Partiephase, Zugzone und Bedenkzeit.

- **Import, Backup & LAN-Sync**
  - Import per PGN sowie direkter Abruf über die öffentlichen APIs von **Chess.com** und **Lichess**.
  - Vollständiger JSON-Export und Wiederherstellung aller Partien, Einstellungen und Lernstände.
  - Lokaler Netzwerk-Sync (WLAN oder USB/ADB) zwischen Desktop-App und Android-App – ohne Cloud-Konto.

---

## Schnellstart (Desktop / Windows)

### Voraussetzungen

- **Node.js 20+** (getestet mit Node 24)
- **Stockfish-Binary**: Für die Desktop-Analyse wird eine lokale Stockfish-Executable benötigt:
  1. Stockfish unter [stockfishchess.org/download](https://stockfishchess.org/download/) herunterladen (z. B. *Windows x86-64 AVX2*).
  2. Die Datei als `engine/stockfish.exe` im Projektordner ablegen (oder alternativ später in den App-Einstellungen auswählen).

### Installation & Start

```bash
git clone https://github.com/simonkuhn-eng/Personal_Chess_Analyzer.git
cd Personal_Chess_Analyzer
npm install
npm run dev
```

### Eigenständiges Windows-Paket erstellen

```bash
npm run package:win
```

Das fertige portable Paket liegt anschließend unter `release/PersonalChessAnalyzer-win32-x64/PersonalChessAnalyzer.exe` (oder lässt sich direkt über `update.bat` / `Start_Chess_Analyzer.bat` aktualisieren und starten).

### Optional: KI-Zugerklärung einrichten

Alle Analyse-, Trainings- und Sync-Funktionen laufen komplett lokal ohne KI-Konto. Wer zusätzlich den Button **`Zug erklären (KI)`** in der Desktop-Partieanalyse nutzen möchte:

1. [Antigravity CLI (`agy`)](https://antigravity.google/docs/cli/reference) installieren und einmalig per `agy` im Terminal anmelden.
2. Desktop-App starten – die Funktion wird im Bereich **Partie Review** automatisch aktiv, sobald `agy` verfügbar ist.

---

## Android-App

Im Unterordner `android-app/` liegt eine eigenständige Android-Wrapper-App mit Offline-Engine (`public/stockfish.wasm` + TypeScript-Fallback), IndexedDB-Persistenz und LAN-/USB-Sync zur Desktop-Version.

Alle Schritte für Web-Asset-Sync und APK-Build sind in [`android-app/README.md`](android-app/README.md) beschrieben.

---

## Datenschutz & Lokal-First

- Alle Partien, Analysen, Lernkarten und Einstellungen bleiben lokal auf deinem Gerät (`%APPDATA%/personal-chess-analyzer` unter Windows bzw. IndexedDB/LocalStorage unter Android).
- Es gibt **keinen eigenen Server** und keine Telemetrie.
- Netzwerkzugriffe erfolgen ausschließlich bei expliziten Nutzeraktionen:
  - Abruf öffentlicher Partiedaten von `api.chess.com` oder `lichess.org` (beim Import),
  - optional beim expliziten Auslösen der KI-Zugerklärung auf dem Desktop,
  - im eigenen Heimnetz/per USB beim LAN-Sync zwischen Desktop und Android.

---

## Entwicklung & Tests

```bash
npm run typecheck          # TypeScript-Prüfung (Frontend & Electron)
npm test                   # Regression-, Highlight-, Produkt- & Persistenztests
npx tsx tests/aiCoach.mts  # Unit-Tests für Stellungsfakten, MCP-Server & KI-Prompts
npm run build              # Produktions-Build (Vite + Electron)
```

---

## Lizenz

MIT – siehe [`package.json`](package.json).
