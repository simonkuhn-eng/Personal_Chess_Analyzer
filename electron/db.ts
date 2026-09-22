import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import { GameAnalysis, GameMetadata, PlayerStats } from '../src/types/chess';

// chess.com/Lichess-Zeitkontrollen einordnen: "600+5", "300", "60/1+3", "1/259199" etc.
function classifyTimeControl(timeControl?: string): string {
  if (!timeControl) return 'Unbekannt';
  const m = timeControl.match(/^(\d+)/);
  if (!m) return 'Unbekannt';
  const base = parseInt(m[1], 10);
  // Lichess-Korrespondenz/Unlimited: sehr große Basis bei "1/N" Format
  if (base > 3600) return 'Unbekannt';
  if (base < 180) return 'Bullet';
  if (base < 480) return 'Blitz';
  if (base < 1500) return 'Schnellschach';
  return 'Klassisch';
}

interface DbData {
  games: GameAnalysis[];
}

export class ChessDatabase {
  private filePath: string;
  private data: DbData = { games: [] };

  constructor() {
    const userDataPath = app.getPath('userData');
    this.filePath = path.join(userDataPath, 'games_db.json');
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        this.data = JSON.parse(raw);
        if (!Array.isArray(this.data.games)) {
          this.data.games = [];
        }
        const uniqueGames = new Map<string, GameAnalysis>();
        for (const game of this.data.games) {
          uniqueGames.set(this.gameFingerprint(game), game);
        }
        if (uniqueGames.size !== this.data.games.length) {
          this.data.games = [...uniqueGames.values()];
          this.save();
        }
      } else {
        this.save();
      }
    } catch (err) {
      console.error('Error loading database:', err);
      this.data = { games: [] };
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.error('Error saving database:', err);
    }
  }

  private gameFingerprint(game: GameAnalysis): string {
    const normalize = (value: string | undefined) => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const moves = (game.moves || []).map((move) => move.uci).join(',');
    return [normalize(game.white), normalize(game.black), moves || normalize(game.pgn)].join('|');
  }

  saveGame(game: GameAnalysis): GameAnalysis {
    const existingIndex = this.data.games.findIndex((g) => g.id === game.id);
    if (existingIndex >= 0) {
      this.data.games[existingIndex] = game;
    } else {
      const fingerprint = this.gameFingerprint(game);
      const duplicateIndex = this.data.games.findIndex((g) => this.gameFingerprint(g) === fingerprint);
      if (duplicateIndex >= 0) {
        return this.data.games[duplicateIndex];
      }
      this.data.games.unshift(game); // most recent first
    }
    this.save();
    return game;
  }

  getGames(): (GameMetadata & { accuracyWhite: number; accuracyBlack: number; mistakeCount: number; blunderCount: number })[] {
    return this.data.games.map((g) => {
      let mistakes = 0;
      let blunders = 0;
      for (const m of g.moves) {
        if (m.quality === 'mistake') mistakes++;
        if (m.quality === 'blunder') blunders++;
      }
      return {
        id: g.id,
        createdAt: g.createdAt,
        event: g.event,
        site: g.site,
        date: g.date,
        white: g.white,
        black: g.black,
        result: g.result,
        whiteElo: g.whiteElo,
        blackElo: g.blackElo,
        eco: g.eco,
        openingName: g.openingName,
        timeControl: g.timeControl,
        accuracyWhite: g.accuracyWhite,
        accuracyBlack: g.accuracyBlack,
        mistakeCount: mistakes,
        blunderCount: blunders,
      };
    });
  }

  getGame(id: string): GameAnalysis | null {
    return this.data.games.find((g) => g.id === id) || null;
  }

  /** Fingerprints aller gespeicherten Partien (Dedup-Abgleich beim chess.com-Import). */
  getFingerprints(): string[] {
    return this.data.games.map((g) => this.gameFingerprint(g));
  }

  deleteGame(id: string): boolean {
    const prevLen = this.data.games.length;
    this.data.games = this.data.games.filter((g) => g.id !== id);
    if (this.data.games.length !== prevLen) {
      this.save();
      return true;
    }
    return false;
  }

  getPlayerStats(targetPlayer: string = 'PlayerA'): PlayerStats {
    const cleanTarget = targetPlayer.trim().toLowerCase();
    
    // Filter games involving player — honest empty stats when the name matches nothing
    const playerGames = this.data.games.filter(
      (g) => g.white.toLowerCase().includes(cleanTarget) || g.black.toLowerCase().includes(cleanTarget)
    );

    let winCount = 0;
    let lossCount = 0;
    let drawCount = 0;
    let totalAcc = 0;
    let countedAccGames = 0;
    const colorStats = {
      white: { games: 0, wins: 0, losses: 0, draws: 0, accSum: 0 },
      black: { games: 0, wins: 0, losses: 0, draws: 0, accSum: 0 },
    };

    let openingBlunders = 0;
    let middlegameBlunders = 0;
    let endgameBlunders = 0;

    let errorSeveritySum = 0;
    let errorSeverityCount = 0;
    let worstError: PlayerStats['worstError'] = null;
    const timeControlMap: Record<
      string,
      { games: number; wins: number; losses: number; draws: number; accSum: number }
    > = {};

    const blunderedPieces: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
    const openingMap: Record<
      string,
      { name: string; eco: string; games: number; wins: number; losses: number; draws: number; accSum: number; blunders: number; whiteGames: number; whiteWins: number; blackGames: number; blackWins: number }
    > = {};

    for (const game of playerGames) {
      const isWhite = game.white.toLowerCase().includes(cleanTarget);
      const isBlack = game.black.toLowerCase().includes(cleanTarget);
      const userColor: 'w' | 'b' = isBlack && !isWhite ? 'b' : 'w';

      // Win / Loss / Draw
      if (game.result === '1-0') {
        if (userColor === 'w') winCount++;
        else lossCount++;
      } else if (game.result === '0-1') {
        if (userColor === 'b') winCount++;
        else lossCount++;
      } else if (game.result === '1/2-1/2') {
        drawCount++;
      }

      // Accuracy
      const userAcc = userColor === 'w' ? game.accuracyWhite : game.accuracyBlack;
      if (userAcc > 0) {
        totalAcc += userAcc;
        countedAccGames++;
      }

      // Zeitkontrollen-Bucket (Bullet/Blitz/Rapid/Klassisch/Unbekannt)
      const tcLabel = classifyTimeControl(game.timeControl);
      if (!timeControlMap[tcLabel]) {
        timeControlMap[tcLabel] = { games: 0, wins: 0, losses: 0, draws: 0, accSum: 0 };
      }
      const tcBucket = timeControlMap[tcLabel];
      tcBucket.games++;
      if (userAcc > 0) tcBucket.accSum += userAcc;
      if ((game.result === '1-0' && userColor === 'w') || (game.result === '0-1' && userColor === 'b')) {
        tcBucket.wins++;
      } else if ((game.result === '0-1' && userColor === 'w') || (game.result === '1-0' && userColor === 'b')) {
        tcBucket.losses++;
      } else {
        tcBucket.draws++;
      }

      // Openings aggregation
      const opKey = game.openingName || game.eco || 'Standard';
      if (!openingMap[opKey]) {
        openingMap[opKey] = {
          name: game.openingName || 'Standard',
          eco: game.eco || 'A00',
          games: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          accSum: 0,
          blunders: 0,
          whiteGames: 0,
          whiteWins: 0,
          blackGames: 0,
          blackWins: 0,
        };
      }
      openingMap[opKey].games++;
      openingMap[opKey].accSum += userAcc;
      const colorBucket = userColor === 'w' ? colorStats.white : colorStats.black;
      colorBucket.games++;
      colorBucket.accSum += userAcc;
      if (userColor === 'w') openingMap[opKey].whiteGames++;
      else openingMap[opKey].blackGames++;
      if ((game.result === '1-0' && userColor === 'w') || (game.result === '0-1' && userColor === 'b')) {
        openingMap[opKey].wins++;
        colorBucket.wins++;
        if (userColor === 'w') openingMap[opKey].whiteWins++;
        else openingMap[opKey].blackWins++;
      } else if ((game.result === '0-1' && userColor === 'w') || (game.result === '1-0' && userColor === 'b')) {
        openingMap[opKey].losses++;
        colorBucket.losses++;
      } else if (game.result === '1/2-1/2') {
        openingMap[opKey].draws++;
        colorBucket.draws++;
      }

      // Moves & Blunder clustering
      for (const move of game.moves) {
        if (move.color !== userColor) continue;

        if (move.quality === 'blunder' || move.quality === 'mistake') {
          // Phase clustering: Opening: <= 10 moves, Middlegame: 11-30, Endgame: 31+
          if (move.moveNumber <= 10) {
            openingBlunders++;
          } else if (move.moveNumber <= 30) {
            middlegameBlunders++;
          } else {
            endgameBlunders++;
          }

          // Blundered piece
          const p = (move.piece || 'p').toLowerCase();
          if (blunderedPieces[p] !== undefined) {
            blunderedPieces[p]++;
          }

          openingMap[opKey].blunders++;

          // Fehlerschwere: Gewinnchancen-Verlust akkumulieren + schlimmsten Fehler tracken
          errorSeveritySum += move.winChanceDrop;
          errorSeverityCount++;
          if (!worstError || move.winChanceDrop > worstError.winChanceDrop) {
            worstError = {
              san: move.san,
              moveNumber: move.moveNumber,
              winChanceDrop: move.winChanceDrop,
              date: game.date,
              openingName: game.openingName || game.eco,
              color: userColor,
            };
          }
        }
      }
    }

    const avgAccuracy = countedAccGames > 0 ? Math.round((totalAcc / countedAccGames) * 10) / 10 : 0;

    const openingsStats = Object.values(openingMap)
      .map((op) => ({
        name: op.name,
        eco: op.eco,
        games: op.games,
        wins: op.wins,
        losses: op.losses,
        draws: op.draws,
        avgAccuracy: op.games > 0 ? Math.round((op.accSum / op.games) * 10) / 10 : 0,
        blunders: op.blunders,
        whiteGames: op.whiteGames,
        whiteWins: op.whiteWins,
        blackGames: op.blackGames,
        blackWins: op.blackWins,
      }))
      .sort((a, b) => b.games - a.games);

    // Genauigkeits-Verlauf: chronologisch nach Partien, nur analysierte (accuracy > 0)
    const accuracyHistory = playerGames
      .filter((g) => {
        const isBlack = g.black.toLowerCase().includes(cleanTarget);
        const isWhite = g.white.toLowerCase().includes(cleanTarget);
        const userColor: 'w' | 'b' = isBlack && !isWhite ? 'b' : 'w';
        return (userColor === 'w' ? g.accuracyWhite : g.accuracyBlack) > 0;
      })
      .map((g) => {
        const isBlack = g.black.toLowerCase().includes(cleanTarget);
        const isWhite = g.white.toLowerCase().includes(cleanTarget);
        const userColor: 'w' | 'b' = isBlack && !isWhite ? 'b' : 'w';
        const win = (userColor === 'w' && g.result === '1-0') || (userColor === 'b' && g.result === '0-1');
        const draw = g.result === '1/2-1/2';
        return {
          date: g.date,
          accuracy: userColor === 'w' ? g.accuracyWhite : g.accuracyBlack,
          result: g.result,
          win,
          draw,
        };
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const timeControlStats = Object.entries(timeControlMap)
      .map(([label, s]) => ({
        label,
        games: s.games,
        wins: s.wins,
        losses: s.losses,
        draws: s.draws,
        avgAccuracy: s.games > 0 ? Math.round((s.accSum / s.games) * 10) / 10 : 0,
        winRate: s.games > 0 ? Math.round((s.wins / s.games) * 100) : 0,
      }))
      .sort((a, b) => b.games - a.games);

    const avgErrorSeverity =
      errorSeverityCount > 0 ? Math.round((errorSeveritySum / errorSeverityCount) * 10) / 10 : 0;

    // Dynamic Coaching Insights
    const coachingInsights: string[] = [];
    const totalBlunders = openingBlunders + middlegameBlunders + endgameBlunders;

    if (totalBlunders > 0) {
      const midPct = Math.round((middlegameBlunders / totalBlunders) * 100);
      const openPct = Math.round((openingBlunders / totalBlunders) * 100);
      const endPct = Math.round((endgameBlunders / totalBlunders) * 100);

      if (midPct >= 50) {
        coachingInsights.push(
          `⚠️ **Mittelspiel-Fokus**: ${midPct}% deiner schwerwiegenden Fehler entstehen im Mittelspiel (Züge 11–30). Achte besonders auf ungedeckte Figuren und gegnerische Taktikmotive nach dem Übergang aus der Eröffnung.`
        );
      } else if (openPct >= 35) {
        coachingInsights.push(
          `📖 **Eröffnungs-Repertoire schärfen**: ${openPct}% deiner Fehler passieren bereits in den ersten 10 Zügen. Wiederhole deine Hauptvarianten und vermeide verfrühte Königsangriffe.`
        );
      } else if (endPct >= 35) {
        coachingInsights.push(
          `👑 **Endspieltechnik**: ${endPct}% deiner Fehler treten im späten Endspiel auf. König-Aktivität und Bauernumwandlungen sind hier dein wichtigster Hebel.`
        );
      }

      // Most blundered piece
      const piecesSorted = Object.entries(blunderedPieces).sort((a, b) => b[1] - a[1]);
      if (piecesSorted[0] && piecesSorted[0][1] > 0) {
        const pieceNames: Record<string, string> = {
          q: 'Damen',
          r: 'Türme',
          b: 'Läufer',
          n: 'Springer',
          p: 'Bauern',
        };
        const pieceName = pieceNames[piecesSorted[0][0]] || 'Figuren';
        coachingInsights.push(
          `♟️ **Taktische Verwundbarkeit (${pieceName})**: Am häufigsten verlierst du oder stellst ein: **${pieceName}** (${piecesSorted[0][1]}x). Halte vor jedem Zug kurz inne: "Steht mein(e) ${pieceName} sicher und gedeckt?".`
        );
      }

      // Fehlerschwere-Insight: avg severity relative to mistake threshold (15%)
      if (avgErrorSeverity > 0) {
        if (avgErrorSeverity >= 22) {
          coachingInsights.push(
            `🌡️ **Fehler haben es in sich**: Deine Fehler kosten im Schnitt ${avgErrorSeverity.toFixed(1)}%-Punkte Gewinnchance - das ist nahe an Patzer-Niveau. Rechne vor jedem Zug kurz durch: "Welche Figuren hängen jetzt und nach meinem Zug?"`
          );
        } else {
          coachingInsights.push(
            `🌡️ **Fehlerschwere moderat**: Deine Fehler kosten im Schnitt ${avgErrorSeverity.toFixed(1)}%-Punkte Gewinnchance. Kleiner Hebel: Nach jedem Gegner-Zug 3 Sekunden "Was hat sich geändert?" checken.`
          );
        }
        if (worstError) {
          coachingInsights.push(
            `💥 **Teuerster Fehler**: ${worstError.san} (Zug ${worstError.moveNumber}${worstError.openingName ? `, ${worstError.openingName}` : ''}) kostete ${Math.round(worstError.winChanceDrop)}%-Punkte Gewinnchance.`
          );
        }
      }
    } else {
      coachingInsights.push(
        '🎯 Analysiere weitere Partien, um personalisierte Fehler-Cluster und taktische Schwerpunkte zu generieren.'
      );
    }

    return {
      playerName: targetPlayer,
      totalGames: playerGames.length,
      winCount,
      lossCount,
      drawCount,
      avgAccuracy,
      colorPerformance: {
        white: {
          games: colorStats.white.games,
          wins: colorStats.white.wins,
          losses: colorStats.white.losses,
          draws: colorStats.white.draws,
          avgAccuracy: colorStats.white.games > 0 ? Math.round((colorStats.white.accSum / colorStats.white.games) * 10) / 10 : 0,
          winRate: colorStats.white.games > 0 ? Math.round((colorStats.white.wins / colorStats.white.games) * 100) : 0,
        },
        black: {
          games: colorStats.black.games,
          wins: colorStats.black.wins,
          losses: colorStats.black.losses,
          draws: colorStats.black.draws,
          avgAccuracy: colorStats.black.games > 0 ? Math.round((colorStats.black.accSum / colorStats.black.games) * 10) / 10 : 0,
          winRate: colorStats.black.games > 0 ? Math.round((colorStats.black.wins / colorStats.black.games) * 100) : 0,
        },
      },
      phaseDistribution: {
        openingBlunders,
        middlegameBlunders,
        endgameBlunders,
      },
      blunderedPieces: {
        p: blunderedPieces.p,
        n: blunderedPieces.n,
        b: blunderedPieces.b,
        r: blunderedPieces.r,
        q: blunderedPieces.q,
      },
      openingsStats,
      accuracyHistory,
      timeControlStats,
      avgErrorSeverity,
      worstError,
      coachingInsights,
    };
  }
}
