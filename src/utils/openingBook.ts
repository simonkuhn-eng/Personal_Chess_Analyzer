/**
 * Eröffnungsbuch: positionsbasierte Buch-Erkennung aus der verifizierten
 * lichess-ECO-Quelle (generiert via scripts/generateOpeningBook.mts).
 *
 * Erkennung über EPD (Feldaufbau + Seite am Zug + Rochaderechte + e.p.-Feld)
 * statt über Zugfolgen — dadurch funktionieren auch Transpositionen
 * (z. B. London via 1.Sf3 d5 2.d4 Sf6 3.Lf4).
 */
import bookData from '../data/openingBook.json';

const epdSet = new Set<string>(bookData.epds);
const nameMap = new Map<string, { eco: string; name: string }>(
  Object.entries(bookData.names).map(([epd, v]) => [epd, v])
);

export function epdOf(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/** Steht diese Stellung irgendwo in einer bekannten ECO-Linie? */
export function isKnownBookPosition(fen: string): boolean {
  return epdSet.has(epdOf(fen));
}

/** ECO-Name der Endstellung, falls diese Position eine Eröffnung abschließt. */
export function getBookOpening(fen: string): { eco: string; name: string } | null {
  return nameMap.get(epdOf(fen)) ?? null;
}
