import { parsePgnMetadata, extractMovesFromPgn } from './pgn';
import { calculateMoveAccuracy, classifyMove, getPlayerWinChance } from './analysis';
import { isKnownBookPosition, getBookOpening } from './openingBook';
import { GameAnalysis, MoveAnalysis, EngineEvalResult, QualitySummary } from '../types/chess';

/** Wird geworfen, wenn eine laufende Analyse über shouldCancel abgebrochen wurde. */
export class AnalysisCancelledError extends Error {
  constructor() {
    super('Analyse wurde abgebrochen.');
    this.name = 'AnalysisCancelledError';
  }
}

/**
 * Analysiert eine PGN-Partie Zug für Zug mit der Stockfish-Engine (via IPC)
 * und erzeugt ein vollständig klassifiziertes GameAnalysis-Objekt.
 * Von PgnImportModal UND ChessComImportModal genutzt — identische Logik.
 */
export async function analyzePgnGame(
  sourcePgn: string,
  depth: number,
  onProgress?: (current: number, total: number) => void,
  shouldCancel?: () => boolean,
): Promise<GameAnalysis> {
  const metadata = parsePgnMetadata(sourcePgn);
  const rawMoves = extractMovesFromPgn(sourcePgn);

  if (rawMoves.length === 0) {
    throw new Error('Keine gültigen Züge im PGN gefunden. Bitte überprüfe das Format.');
  }

  onProgress?.(0, rawMoves.length);

  // Electron API check
  const electronAPI = window.electronAPI;

  const analyzedMoves: MoveAnalysis[] = [];
  const summaryWhite: QualitySummary = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, miss: 0 };
  const summaryBlack: QualitySummary = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, miss: 0 };

  let whiteAccSum = 0;
  let blackAccSum = 0;
  let whiteCount = 0;
  let blackCount = 0;

  // Evaluate initial position before move 1
  let previousEval: EngineEvalResult = {
    scoreCp: 20,
    bestMoveUci: 'e2e4',
    pv: ['e2e4'],
    depth: 1,
  };

  if (shouldCancel?.()) {
    throw new AnalysisCancelledError();
  }

  if (electronAPI) {
    previousEval = await electronAPI.engine.evaluateFen(rawMoves[0].fenBefore, depth);
  }

  let outOfBook = false;

  for (let i = 0; i < rawMoves.length; i++) {
    if (shouldCancel?.()) {
      throw new AnalysisCancelledError();
    }
    const m = rawMoves[i];
    onProgress?.(i + 1, rawMoves.length);

    // Buch-Erkennung: Solange die Partie in einer bekannten ECO-Linie bleibt,
    // gilt jeder Zug als Buchzug. Sobald eine Stellung unbekannt ist, wird
    // dauerhaft normal klassifiziert (Latch — keine Rueckkehr ins Buch).
    let isBookMove = false;
    let bookName: string | null = null;
    if (!outOfBook) {
      if (isKnownBookPosition(m.fenBefore) && isKnownBookPosition(m.fenAfter)) {
        isBookMove = true;
        const op = getBookOpening(m.fenAfter);
        if (op) bookName = op.eco === 'REP' ? op.name : `${op.eco} – ${op.name}`;
      } else {
        outOfBook = true;
      }
    }

    let currentEval: EngineEvalResult;
    if (electronAPI) {
      currentEval = await electronAPI.engine.evaluateFen(m.fenAfter, depth);
    } else {
      // Fallback evaluation for web preview
      currentEval = {
        scoreCp: Math.round((Math.sin(i * 0.4) * 150)),
        bestMoveUci: m.uci,
        pv: [m.uci],
        depth,
      };
    }

    const isBest = previousEval.bestMoveUci === m.uci;
    const classification = classifyMove({
      color: m.color,
      evalBefore: previousEval,
      evalAfter: currentEval,
      isPlayedMoveBest: isBest,
      plyNumber: m.ply,
      isBookMove,
      bookName,
    });

    // Tally summary
    const summary = m.color === 'w' ? summaryWhite : summaryBlack;
    summary[classification.quality]++;

    const winChanceBefore = getPlayerWinChance(previousEval, m.color);
    const winChanceAfter = getPlayerWinChance(currentEval, m.color);
    const acc = calculateMoveAccuracy(classification.winChanceDrop);
    if (m.color === 'w') {
      whiteAccSum += acc;
      whiteCount++;
    } else {
      blackAccSum += acc;
      blackCount++;
    }

    analyzedMoves.push({
      ply: m.ply,
      moveNumber: m.moveNumber,
      color: m.color,
      san: m.san,
      uci: m.uci,
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured,
      isCheck: m.isCheck,
      isCheckmate: m.isCheckmate,
      fenBefore: m.fenBefore,
      fenAfter: m.fenAfter,
      evalBefore: previousEval,
      evalAfter: currentEval,
      winChanceBefore,
      winChanceAfter,
      winChanceDrop: classification.winChanceDrop,
      quality: classification.quality,
      comment: classification.comment,
    });

    previousEval = currentEval;
  }

  const accuracyWhite = whiteCount > 0 ? Math.round((whiteAccSum / whiteCount) * 10) / 10 : 80;
  const accuracyBlack = blackCount > 0 ? Math.round((blackAccSum / blackCount) * 10) / 10 : 80;

  const completeGame: GameAnalysis = {
    ...metadata,
    pgn: sourcePgn,
    accuracyWhite,
    accuracyBlack,
    summaryWhite,
    summaryBlack,
    moves: analyzedMoves,
  };

  return completeGame;
}
