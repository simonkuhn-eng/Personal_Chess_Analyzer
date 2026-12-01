# Personal Chess Analyzer

[![CI](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/simonkuhn-eng/Personal_Chess_Analyzer?label=Download)](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases/latest)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6)
![Electron](https://img.shields.io/badge/Electron-Desktop-47848F)
![Android](https://img.shields.io/badge/Android-Capacitor-3DDC84)

An offline-first chess review and training app for Windows and Android. Import your games from Chess.com, Lichess, or PGN files, review mistakes with Stockfish without handing your data to a third-party server, and drill your own recurring errors with spaced-repetition flashcards.

---

## Download

| Platform | Direct Download (Latest Release) | Notes |
| --- | --- | --- |
| **Windows (Installer)** | [PersonalChessAnalyzer-Windows-Setup.exe](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases/latest/download/PersonalChessAnalyzer-Windows-Setup.exe) | Setup wizard, Start Menu shortcut, clean uninstaller, Stockfish included |
| **Windows (Portable)** | [PersonalChessAnalyzer-Windows-Portable.zip](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases/latest/download/PersonalChessAnalyzer-Windows-Portable.zip) | Extract and launch `PersonalChessAnalyzer.exe`, Stockfish included |
| **Android** | [PersonalChessAnalyzer-Android.apk](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases/latest/download/PersonalChessAnalyzer-Android.apk) | Offline Stockfish WebAssembly, mistake drills, Wi-Fi/USB sync |

Verify checksums with [SHA256SUMS.txt](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases/latest/download/SHA256SUMS.txt) or browse [all releases](https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/releases).

> Unsigned open-source Windows builds trigger a SmartScreen warning on first launch (**More info → Run anyway**).

---

## Screenshots

### Game Review
Win-chance chart, top 3 Stockfish lines, best-move/threat arrows, opening-book detection, and variation playback on the board.

![Game Review](docs/screenshots/game-review.png)

### Plain-Language Move Explanations
Optional explanations summarize why a move loses ground in practical chess terms. Hovering over a mentioned move (e.g., `11... Nxb4!` or `Bxg3`) previews it directly on the board.

![Move Explanations](docs/screenshots/ai-coach.png)

### Mistake Flashcards
Automatically collects inaccuracies, mistakes, blunders, and missed wins into interactive board drills with scheduled intervals up to 30-day mastery.

![Mistake Cards](docs/screenshots/mistake-cards.png)

### Diagnostics & Trends
Breaks down accuracy over time, error density by move phase, missed tactical motifs, and rating-bucket performance.

![Diagnostics](docs/screenshots/diagnostics.png)

---

## Highlights

- **Local-First Storage & Privacy:** Games, training history, and settings stay on your machine (SQLite on Desktop, local storage on Android) with JSON backup export/restore. Public Chess.com/Lichess imports need only a username.
- **Honest Move Classification:** Separates opening-book membership from move quality, filters unreliable shallow engine evals, and distinguishes true missed tactics from hopeless positions.
- **Desktop ↔ Android Sync:** Sync your archive and flashcard progress directly over local Wi-Fi or USB (`adb reverse`) with no cloud account required.
- **EN / DE Interface:** Switch between English and German in **Settings**.

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript UI"]
  Wasm["Stockfish WebAssembly\n(Android / Web)"]
  IPC["Electron IPC Bridge"]
  DB["SQLite Archive\n(electron/db.ts)"]
  SF["Native Stockfish UCI\n(electron/stockfish.ts)"]
  Sync["LAN & USB Sync\n(electron/lanSync.ts)"]
  Android["Android App\n(Capacitor)"]

  UI -->|Mobile| Wasm
  UI -->|Desktop| IPC
  IPC --> DB
  IPC --> SF
  IPC --> Sync
  Android <-->|Wi-Fi or ADB| Sync
```

---

## Development

Requires **Node.js 20+**. For desktop engine analysis in dev mode, download a Stockfish binary (see [engine/README.txt](engine/README.txt)) and place it at `engine/stockfish.exe` (or configure the path in **Settings**).

```bash
git clone https://github.com/simonkuhn-eng/Personal_Chess_Analyzer.git
cd Personal_Chess_Analyzer
npm install

# Verify types, tests, and production bundle
npm run typecheck
npm test
npx tsx tests/aiCoach.mts
npx tsx tests/trainingDeckUpgrade.mts
npm run build

# Run desktop app in development
npm run dev:electron

# Build portable Windows bundle
npm run package:win
```

---

## License

Released under the **GNU General Public License v3.0 (GPL-3.0-or-later)** — see [LICENSE](LICENSE).

Third-party software used in this project:
- [Stockfish](https://github.com/official-stockfish/Stockfish) & [niklasf/stockfish.js](https://github.com/niklasf/stockfish.js) — GNU GPL v3
- [chess.js](https://github.com/jhlywa/chess.js) — BSD-2-Clause
- [lucide-react](https://github.com/lucide-icons/lucide) — ISC License
