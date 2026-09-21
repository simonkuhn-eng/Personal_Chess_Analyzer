import { Chess } from 'chess.js';
import { GameMetadata } from '../types/chess';

// Standard openings lookup table for common initial move sequences
const COMMON_OPENINGS: Record<string, { eco: string; name: string }> = {
  'e4': { eco: 'B00', name: "King's Pawn Opening" },
  'd4': { eco: 'A40', name: "Queen's Pawn Opening" },
  'c4': { eco: 'A10', name: 'English Opening' },
  'Nf3': { eco: 'A04', name: 'Reti Opening' },
  'e4 e5': { eco: 'C20', name: 'Open Game' },
  'e4 c5': { eco: 'B20', name: 'Sicilian Defense' },
  'e4 e6': { eco: 'C00', name: 'French Defense' },
  'e4 c6': { eco: 'B10', name: 'Caro-Kann Defense' },
  'e4 d5': { eco: 'B01', name: 'Scandinavian Defense' },
  'e4 d6': { eco: 'B07', name: 'Pirc Defense' },
  'd4 d5': { eco: 'D00', name: 'Closed Game' },
  'd4 Nf6': { eco: 'A45', name: 'Indian Defense' },
  'd4 d5 c4': { eco: 'D06', name: "Queen's Gambit" },
  'd4 d5 c4 e6': { eco: 'D30', name: "Queen's Gambit Declined" },
  'd4 d5 c4 dxc4': { eco: 'D20', name: "Queen's Gambit Accepted" },
  'd4 d5 Bf4': { eco: 'D00', name: 'London System' },
  'd4 Nf6 c4 g6': { eco: 'E60', name: "King's Indian Defense" },
  'd4 Nf6 c4 e6': { eco: 'E00', name: 'Nimzo / Bogo / Queen Indian' },
  'e4 e5 Nf3 Nc6 Bc4': { eco: 'C50', name: 'Italian Game' },
  'e4 e5 Nf3 Nc6 Bb5': { eco: 'C60', name: 'Ruy Lopez' },
  'e4 e5 Nf3 Nc6 d4': { eco: 'C44', name: 'Scotch Game' },
  'e4 e5 Nf3 Nf6': { eco: 'C42', name: 'Petrov Defense' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6': { eco: 'B90', name: 'Sicilian Najdorf' },
};

export function parsePgnMetadata(pgnText: string): GameMetadata {
  const chess = new Chess();
  try {
    chess.loadPgn(pgnText);
  } catch (err) {
    // Tolerant parse
  }

  const header = chess.header();

  const white = header['White'] || 'White';
  const black = header['Black'] || 'Black';
  const date = header['Date'] || new Date().toISOString().split('T')[0];
  const result = header['Result'] || '*';
  const event = header['Event'] || 'Casual Game';
  const site = header['Site'] || 'Local';
  const whiteElo = header['WhiteElo'] || undefined;
  const blackElo = header['BlackElo'] || undefined;
  let eco = header['ECO'];
  let openingName = header['Opening'];

  // If opening not in PGN header, match the longest known book prefix.
  if (!openingName) {
    const history = chess.history();
    for (let len = Math.min(10, history.length); len >= 1; len--) {
      const seq = history.slice(0, len).join(' ');
      if (COMMON_OPENINGS[seq]) {
        eco = eco || COMMON_OPENINGS[seq].eco;
        openingName = COMMON_OPENINGS[seq].name;
        break;
      }
    }
  }

  return {
    id: 'game_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: new Date().toISOString(),
    event,
    site,
    date,
    white,
    black,
    result,
    whiteElo,
    blackElo,
    eco: eco || 'A00',
    openingName: openingName || 'Standard Opening',
    timeControl: header['TimeControl'] || undefined,
  };
}

export function extractMovesFromPgn(pgnText: string): {
  fenBefore: string;
  fenAfter: string;
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: string;
  captured?: string;
  color: 'w' | 'b';
  isCheck: boolean;
  isCheckmate: boolean;
  ply: number;
  moveNumber: number;
}[] {
  const chess = new Chess();
  chess.loadPgn(pgnText);

  const history = chess.history({ verbose: true });
  const simulator = new Chess();
  const moves = [];

  for (let i = 0; i < history.length; i++) {
    const fenBefore = simulator.fen();
    const move = history[i];
    const played = simulator.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
    const fenAfter = simulator.fen();

    moves.push({
      fenBefore,
      fenAfter,
      san: move.san,
      uci: move.from + move.to + (move.promotion || ''),
      from: move.from,
      to: move.to,
      piece: move.piece,
      captured: move.captured,
      color: move.color,
      isCheck: simulator.inCheck(),
      isCheckmate: simulator.isCheckmate(),
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
    });
  }

  return moves;
}

/**
 * Stabiler Fingerprint einer Partie: "normalisiert weiß | schwarz | UCI-Zugfolge".
 * MUSS exakt der gameFingerprint-Formel aus electron/db.ts entsprechen,
 * sonst schlägt die Duplikaterkennung still fehl!
 */
export function gameFingerprint(white: string, black: string, uciMoves: string[], pgn?: string): string {
  const normalize = (value: string | undefined) => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const moves = (uciMoves || []).join(',');
  return [normalize(white), normalize(black), moves || normalize(pgn)].join('|');
}
