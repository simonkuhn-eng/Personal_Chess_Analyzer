/**
 * Regressionstests für die P0-Audit-Umsetzung (T01–T06).
 * Läuft ohne Electron/Engine: testet nur die pure Logic
 * (pgn.ts, analysis.ts, jsonStore.ts, LineAssembler, isValidFen).
 *
 * WICHTIG: Module werden via createRequire geladen (Runtime-CJS-Zugriff).
 * Grund: tsx + package.json ohne "type": "module" → statische ESM-Named-Imports
 * aus transpilierten CJS-Modulen scheitern an der cjs-module-lexer-Erkennung
 * ("does not provide an export named"). require() greift zur Laufzeit auf
 * module.exports zu — robust. Typsicherheit via typeof import(...)-Casts
 * (Type-Level, zur Laufzeit entfernt).
 *
 * Ausführen: npm test  (tsx tests/regression.mts)
 */
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Chess as ChessInstance } from 'chess.js';
import type { parsePgnMetadata as ParsePgnMeta, extractMovesFromPgn as ExtractMoves } from '../src/utils/pgn';
import type { classifyMove as ClassifyMove, formatEval as FormatEval, calculateWinChance as CalcWinChance, terminalEval as TerminalEval } from '../src/utils/analysis';
import type { writeJsonFileAtomic as WriteJsonAtomic } from '../electron/jsonStore';
import type { LineAssembler as LineAssemblerType, isValidFen as IsValidFen } from '../electron/uci';

const require = createRequire(import.meta.url);

const { Chess } = require('chess.js') as { Chess: new (fen?: string) => ChessInstance };
const { parsePgnMetadata, extractMovesFromPgn } = require('../src/utils/pgn') as {
  parsePgnMetadata: typeof ParsePgnMeta;
  extractMovesFromPgn: typeof ExtractMoves;
};
const { classifyMove, formatEval, calculateWinChance, terminalEval } = require('../src/utils/analysis') as {
  classifyMove: typeof ClassifyMove;
  formatEval: typeof FormatEval;
  calculateWinChance: typeof CalcWinChance;
  terminalEval: typeof TerminalEval;
};
const { writeJsonFileAtomic } = require('../electron/jsonStore') as { writeJsonFileAtomic: typeof WriteJsonAtomic };
const { LineAssembler, isValidFen } = require('../electron/uci') as {
  LineAssembler: typeof LineAssemblerType;
  isValidFen: typeof IsValidFen;
};

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`);
  }
}

function section(title: string): void {
  console.log(`\n${title}`);
}

// ---------------------------------------------------------------------------
section('T06 — Stabile Partieidentität');
// ---------------------------------------------------------------------------

const PGN_MANUAL = `[Event "Casual Game"]
[Site "Local"]
[Date "2024.01.15"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *`;

const m1 = parsePgnMetadata(PGN_MANUAL);
const m2 = parsePgnMetadata(PGN_MANUAL);
check('Gleiche PGN → identische ID (keine Zufalls-UUID mehr)', m1.id === m2.id);
check('ID hat stabiles Format (game_ + 16 Hex)', /^game_[0-9a-f]{16}$/.test(m1.id), m1.id);

const differentDate = parsePgnMetadata(PGN_MANUAL.replace('2024.01.15', '2024.02.20'));
check('Unterschiedliches Datum → unterschiedliche ID (F07)', differentDate.id !== m1.id);

const differentMoves = parsePgnMetadata(PGN_MANUAL.replace('5. O-O Be7', '5. O-O d6'));
check('Unterschiedliche Zugfolge → unterschiedliche ID', differentMoves.id !== m1.id);

const PGN_CHESSCOM = PGN_MANUAL.replace('[Site "Local"]', '[Site "https://www.chess.com/game/live/987654321"]');
const cc1 = parsePgnMetadata(PGN_CHESSCOM);
const cc2 = parsePgnMetadata(PGN_CHESSCOM.replace('2024.01.15', '2024.03.01'));
check('chess.com-Live-URL → ID nur aus der Partie-ID (datumstabil)', cc1.id === cc2.id);
check('chess.com-ID unterscheidet sich von manueller ID', cc1.id !== m1.id);
check('chess.com-ID hat stabiles Format', /^game_[0-9a-f]{16}$/.test(cc1.id));

// ---------------------------------------------------------------------------
section('T04 — Buchzug ↔ Zugqualität getrennt');
// ---------------------------------------------------------------------------

const evalBeforeEqual = { scoreCp: 0, bestMoveUci: 'e2e4', pv: ['e2e4'], depth: 14, status: 'complete' as const };
const evalAfterBlunder = { scoreCp: -1500, bestMoveUci: 'e7e5', pv: ['e7e5'], depth: 14, status: 'complete' as const };

const bookBlunder = classifyMove({
  color: 'w',
  evalBefore: evalBeforeEqual,
  evalAfter: evalAfterBlunder,
  isPlayedMoveBest: false,
  plyNumber: 3,
  isBookMove: true,
  bookName: 'Barnes Opening',
});
check('Buchzug mit Patzer → quality ist blunder, NICHT book', bookBlunder.quality === 'blunder', bookBlunder);
check('Buchzugehörigkeit als openingAnnotation erhalten', bookBlunder.openingAnnotation === 'Buchzug (Barnes Opening)');
check('winChanceDrop ist real, nicht 0', bookBlunder.winChanceDrop > 25, bookBlunder.winChanceDrop);

const bookBest = classifyMove({
  color: 'w',
  evalBefore: evalBeforeEqual,
  evalAfter: { scoreCp: 10, bestMoveUci: 'e2e4', pv: ['e2e4'], depth: 14, status: 'complete' },
  isPlayedMoveBest: true,
  plyNumber: 1,
  isBookMove: true,
  bookName: 'Italian Game',
});
check('Buchzug-Bestzug → quality best (normale Bewertung)', bookBest.quality === 'best');
check('Buchzug-Bestzug → openingAnnotation gesetzt', bookBest.openingAnnotation === 'Buchzug (Italian Game)');

const plainMove = classifyMove({
  color: 'b',
  evalBefore: evalBeforeEqual,
  evalAfter: { scoreCp: 25, bestMoveUci: 'g1f3', pv: ['g1f3'], depth: 14, status: 'complete' },
  isPlayedMoveBest: false,
  plyNumber: 5,
  isBookMove: false,
});
check('Nicht-Buchzug → openingAnnotation undefined', plainMove.openingAnnotation === undefined);

// Instabilitätsguard: Bestzug laut Suche, aber großer Verlust → ehrliche Kennzeichnung
const unstable = classifyMove({
  color: 'w',
  evalBefore: evalBeforeEqual,
  evalAfter: { scoreCp: -900, bestMoveUci: 'e2e4', pv: ['e2e4'], depth: 14, status: 'complete' },
  isPlayedMoveBest: true,
  plyNumber: 20,
});
check('Bestzug + winChanceDrop ≥ 15 → inaccuracy (Instabilitätsguard)', unstable.quality === 'inaccuracy', unstable);

// Alte Heuristik darf nicht zurückkommen: kein plyNumber-basiertes 'book'
const earlyBest = classifyMove({
  color: 'w',
  evalBefore: evalBeforeEqual,
  evalAfter: { scoreCp: 20, bestMoveUci: 'e2e4', pv: ['e2e4'], depth: 14, status: 'complete' },
  isPlayedMoveBest: true,
  plyNumber: 2,
  isBookMove: false,
});
check('Früher Bestzug ohne Buch → quality best, NICHT book (Heuristik entfernt)', earlyBest.quality === 'best');

// ---------------------------------------------------------------------------
section('T03 — Matt/Remis/Terminal-Handling');
// ---------------------------------------------------------------------------

check("formatEval(mate 0, weiß gewinnt) → '#'", formatEval(100000, 0) === '#');
check("formatEval(mate 0, schwarz gewinnt) → '-#'", formatEval(-100000, 0) === '-#');
check('formatEval(mate 2) → M2', formatEval(0, 2) === 'M2');
check('formatEval(cp) → +1.4', formatEval(140) === '+1.4');

// Narrenmatt: 1.f3 e5 2.g4 Dh4#
const foolMate = new Chess();
foolMate.move('f3');
foolMate.move('e5');
foolMate.move('g4');
foolMate.move('Qh4');
const foolTerminal = terminalEval(foolMate);
check('Narrenmatt wird als terminal erkannt', foolTerminal !== null);
check('Schwarz hat mattgesetzt → scoreCp negativ (white-POV)', foolTerminal?.scoreCp === -100000, foolTerminal);
check('Terminal-Eval: bestMoveUci leer, status complete', foolTerminal?.bestMoveUci === '' && foolTerminal?.status === 'complete');

// Win-Chance für terminale Bewertung: Schwarz gewinnt → Weiß ~0%
check('calculateWinChance(-100000) ≈ 0%', calculateWinChance(-100000) < 0.1);

// Patt-Stellung → Remis-Bewertung 0
const stalemate = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
check('Test-FEN ist tatsächlich Patt', stalemate.isStalemate());
const staleTerminal = terminalEval(stalemate);
check('Patt → scoreCp 0, status complete', staleTerminal?.scoreCp === 0 && staleTerminal?.status === 'complete', staleTerminal);

// Nicht-terminale Stellung → null (Engine entscheidet)
const openGame = new Chess();
openGame.move('e4');
check('Offene Stellung → terminalEval null', terminalEval(openGame) === null);

// ---------------------------------------------------------------------------
section('T05 — Atomare Persistenz');
// ---------------------------------------------------------------------------

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pca-regression-'));
const target = path.join(tmpDir, 'games_db.json');
writeJsonFileAtomic(target, { games: [{ id: 'g1' }] });
check('Atomarer Write erzeugt gültiges JSON', JSON.parse(fs.readFileSync(target, 'utf-8')).games.length === 1);

const leftovers = fs.readdirSync(tmpDir).filter((f) => f.includes('.tmp-'));
check('Keine tmp-Restdateien nach erfolgreichem Write', leftovers.length === 0, leftovers);

let threw = false;
try {
  writeJsonFileAtomic(path.join(tmpDir, 'does-not-exist', 'x.json'), { a: 1 });
} catch {
  threw = true;
}
check('Schreibfehler werden PROPAGIERT, nicht verschluckt (T05)', threw);

let threwInvalid = false;
try {
  // Echte Zirkularreferenz (nicht {circular: null} — das ist gültiges JSON!)
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  writeJsonFileAtomic(target, circular);
} catch {
  threwInvalid = true;
}
check('Nicht-serialisierbare Daten werfen Fehler (kein kaputtes JSON)', threwInvalid);

fs.rmSync(tmpDir, { recursive: true, force: true });

// ---------------------------------------------------------------------------
section('T02 — UCI-Zeilenparsing & IPC-Grenze');
// ---------------------------------------------------------------------------

const assembler = new LineAssembler();
let lines = assembler.push('info depth 1 score cp 10 pv e2e4\r\nbestmo');
check('Geteilte Zeile an Chunk-Grenze: erster Chunk → 1 Zeile', lines.length === 1, lines);
lines = assembler.push('ve e2e4\ninfo depth 2');
check('Fortsetzungs-Chunk vervollständigt bestmove-Zeile', lines[0] === 'bestmove e2e4', lines);
lines = assembler.push(' score cp 20 pv d2d4\r\n\r\n');
check('CRLF + Leerzeilen korrekt getrennt', lines.length === 2 && lines[1] === '', lines);

check('isValidFen akzeptiert Startstellung', isValidFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
check('isValidFen lehnt Müll ab (kein freier Text an Engine)', !isValidFen('DROP TABLE games; --'));
check('isValidFen lehnt leeren String ab', !isValidFen(''));
check('isValidFen lehnt falschen Typ ab', !isValidFen(42 as unknown as string));

// ---------------------------------------------------------------------------
section('Extraktion — Promotion & SetUp/FEN');
// ---------------------------------------------------------------------------

const promoPgn = `[Event "T"]
[Site "Local"]
[Date "2024.01.01"]
[White "W"]
[Black "B"]
[Result "1-0"]

1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Bd7 5. bxa8=Q *`;
const promoMoves = extractMovesFromPgn(promoPgn);
check('Umwandlungszug enthält promotion + uci-Suffix', promoMoves.some((mv) => mv.promotion === 'q' && mv.uci === 'b7a8q'), promoMoves.find((mv) => mv.uci === 'b7a8q'));
check('fenBefore/fenAfter für alle Züge vorhanden', promoMoves.every((mv) => mv.fenBefore && mv.fenAfter));

const setUpPgn = `[Event "T"]
[Site "Local"]
[Date "2024.01.01"]
[White "W"]
[Black "B"]
[Result "*"]
[SetUp "1"]
[FEN "k7/8/8/8/8/8/8/K6R w - - 0 1"]

1. Rh7 *`;
const setUpMoves = extractMovesFromPgn(setUpPgn);
check('SetUp/FEN-Partie: fenBefore nutzt die Start-FEN', setUpMoves[0]?.fenBefore === 'k7/8/8/8/8/8/8/K6R w - - 0 1', setUpMoves[0]?.fenBefore);
check('SetUp/FEN-Partie: Zug korrekt nachgespielt', setUpMoves[0]?.uci === 'h1h7', setUpMoves[0]);

// ===========================================================================
section('Phase 2 — T12/T13/T14 (Farb-Resolver, Phasen-Heuristik, Zeitklassen, Buch-Erkennung, ehrliches ECO)');
const {
  resolvePlayerColor,
  isEndgamePosition,
  findEvidencedLostPiece,
} = require('../src/utils/moveInsights') as typeof import('../src/utils/moveInsights');
const { classifyTimeControl } = require('../electron/db') as typeof import('../electron/db');

check('resolvePlayerColor: weiß', resolvePlayerColor('PlayerA', 'Gegner', 'PlayerA') === 'w');
check('resolvePlayerColor: schwarz', resolvePlayerColor('Gegner', 'PlayerA', 'PlayerA') === 'b');
check('resolvePlayerColor: null bei Fremdpartie', resolvePlayerColor('A', 'B', 'PlayerA') === null);
check('isEndgamePosition: Startstellung = nein', isEndgamePosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') === false);
check('isEndgamePosition: geringes Material = ja', isEndgamePosition('8/5k2/8/8/8/3K4/4P3/8 w - - 0 1') === true);
const hangFen = 'k7/8/8/3q4/8/8/8/K2Q4 b - - 0 1';
check('findEvidencedLostPiece: Dame per PV belegbar', findEvidencedLostPiece(hangFen, ['d5d1'], 'w') === 'q', findEvidencedLostPiece(hangFen, ['d5d1'], 'w'));
check('findEvidencedLostPiece: ohne PV null', findEvidencedLostPiece(hangFen, undefined, 'w') === null);
check('classifyTimeControl: timeClass hat Vorrang', classifyTimeControl('600', 'blitz') === 'Blitz' && classifyTimeControl('60', 'rapid') === 'Schnellschach');
check('classifyTimeControl: Sekunden-Parsing', classifyTimeControl('60+0') === 'Bullet' && classifyTimeControl('600') === 'Schnellschach' && classifyTimeControl('1800') === 'Klassisch');
check('classifyTimeControl: Unbekannt', classifyTimeControl('*') === 'Unbekannt' && classifyTimeControl(undefined, undefined) === 'Unbekannt');
const caroMeta = parsePgnMetadata(`[Event "T"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 *`);
check('Buch-Erkennung: Caro-Kann ohne ECO-Header (T12)', caroMeta.openingName.includes('Caro-Kann') && caroMeta.eco === 'B15', caroMeta);
const fenMeta = parsePgnMetadata(`[Event "T"]\n[Site "Local"]\n[Date "2024.01.01"]\n[White "W"]\n[Black "B"]\n[Result "*"]\n[SetUp "1"]\n[FEN "k7/8/8/8/8/8/8/K6R w - - 0 1"]\n\n1. Rh7 *`);
check('Buch-Erkennung: ehrliches Eco leer statt A00 (T12)', fenMeta.eco === '' && fenMeta.openingName === 'Standard Opening', fenMeta);

// ---------------------------------------------------------------------------
console.log(`\n════════════════════════════════`);
console.log(`Ergebnis: ${passed} bestanden, ${failed} fehlgeschlagen`);
console.log(`════════════════════════════════`);
process.exit(failed > 0 ? 1 : 0);
