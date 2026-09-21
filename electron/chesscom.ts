// Lädt alle Partien eines Spielers für einen Monat aus dem öffentlichen
// chess.com-Publikations-API (JSON-Endpunkt). Läuft im Main-Prozess, damit
// kein CORS-Problem entsteht und ein korrekter User-Agent gesendet wird
// (chess.com verlangt einen aussagekräftigen UA).

export interface ChessComGameSummary {
  pgn: string;
  url?: string;
  timeClass?: string;
  timeControl?: string;
  endTime?: number;
  white: string;
  black: string;
  result: string;
  date?: string;
}

interface ChessComPlayerInfo {
  username: string;
  result: string;
  rating?: number;
}

interface ChessComApiGame {
  url?: string;
  pgn?: string;
  time_control?: string | number;
  time_class?: string;
  time_increment?: number;
  end_time?: number;
  rated?: boolean;
  white?: ChessComPlayerInfo;
  black?: ChessComPlayerInfo;
}

const USER_AGENT = 'PersonalChessAnalyzer/1.0 (personal chess analysis tool)';

function parseTag(pgn: string, tag: string): string | undefined {
  const match = pgn.match(new RegExp(`\\[${tag} "([^"]*)"\\]`));
  return match && match[1] ? match[1] : undefined;
}

export async function fetchMonthlyGames(username: string, year: number, month: number): Promise<ChessComGameSummary[]> {
  const cleanName = username.trim();
  if (!cleanName) {
    throw new Error('Kein chess.com-Benutzername angegeben.');
  }

  const url = `https://api.chess.com/pub/player/${encodeURIComponent(cleanName)}/games/${year}/${String(month).padStart(2, '0')}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 404) {
      return []; // Kein Archiv für diesen Monat = keine Partien
    }
    if (response.status === 403) {
      throw new Error('Chess.com hat die Anfrage abgelehnt (403). Bitte später erneut versuchen.');
    }
    if (!response.ok) {
      throw new Error(`Chess.com-Monatsarchiv konnte nicht geladen werden (HTTP ${response.status}).`);
    }

    const payload = (await response.json()) as { games?: ChessComApiGame[] };
    const games = Array.isArray(payload.games) ? payload.games : [];

    const summaries: ChessComGameSummary[] = [];
    for (const game of games) {
      if (!game.pgn) continue;
      const white = game.white?.username || parseTag(game.pgn, 'White') || 'White';
      const black = game.black?.username || parseTag(game.pgn, 'Black') || 'Black';
      const result = parseTag(game.pgn, 'Result') || '*';
      summaries.push({
        pgn: game.pgn,
        url: game.url,
        timeClass: game.time_class,
        timeControl: typeof game.time_control === 'string' ? game.time_control : undefined,
        endTime: game.end_time,
        white,
        black,
        result,
        date: parseTag(game.pgn, 'Date'),
      });
    }

    // Neueste zuerst (end_time absteigend)
    summaries.sort((a, b) => (b.endTime || 0) - (a.endTime || 0));
    return summaries;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timeout beim Laden des chess.com-Monatsarchivs.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
