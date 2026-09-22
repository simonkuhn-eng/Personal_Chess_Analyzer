/**
 * Generiert src/data/openingBook.json aus der verifizierten lichess-ECO-Quelle
 * (github.com/lichess-org/chess-openings, TSV: eco/name/pgn).
 *
 * Für jede Eröffnung werden ALLE Zwischenstellungen als EPD (Feldaufbau +
 * Seite am Zug + Rochaderechte + e.p.-Feld) gesammelt -> positionsbasierte
 * Buch-Erkennung, die auch Transpositionen abdeckt.
 *
 * Ausführen:  npx tsx scripts/generateOpeningBook.mts
 */
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';
import { REPERTOIRE_LINES } from '../src/data/repertoire';

const LETTERS = ['a', 'b', 'c', 'd', 'e'];
const RAW_BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
const OUT_PATH = resolve(import.meta.dirname!, '../src/data/openingBook.json');

async function loadTsv(letter: string): Promise<string> {
  const local = resolve(import.meta.dirname!, `../../eco-${letter}.tsv`);
  if (existsSync(local)) {
    console.log(`  ${letter}.tsv: lokal gefunden`);
    return readFileSync(local, 'utf-8');
  }
  const url = `${RAW_BASE}/${letter}.tsv`;
  console.log(`  ${letter}.tsv: lade ${url} …`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
  return res.text();
}

function addLine(uciMoves: string[], label: string): boolean {
  try {
    const chess = new Chess();
    const epd = () => chess.fen().split(' ').slice(0, 4).join(' ');
    epdSet.add(epd());
    // Jede Hauptlinien-Zwischenstellung erhaelt den schlichten Linien-Namen
    // (laeuft VOR den Deviations -> spezifische Branch-Namen ueberschreiben
    // nur Positionen ab dem Abweichungspunkt).
    if (!nameMap.has(epd())) nameMap.set(epd(), { eco: 'REP', name: label });
    for (const u of uciMoves) {
      chess.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
      epdSet.add(epd());
      if (!nameMap.has(epd())) nameMap.set(epd(), { eco: 'REP', name: label });
    }
    return true;
  } catch {
    return false;
  }
}

function sanPgnToUci(pgn: string): string[] {
  const sans = pgn
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const chess = new Chess();
  const uci: string[] = [];
  for (const san of sans) {
    const move = chess.move(san);
    if (!move) throw new Error(`Illegaler SAN: ${san} in "${pgn}"`);
    uci.push(`${move.from}${move.to}${move.promotion ?? ''}`);
  }
  return uci;
}

const epdSet = new Set<string>();
const nameMap = new Map<string, { eco: string; name: string }>();

let parsed = 0;
let skipped = 0;
let repLines = 0;

// 1) Repertoire-Linien des Nutzers injizieren (deep book fuer London,
//    Caro-Kann, Slawisch — ECO listet z. B. den direkten London-Aufbau
//    1.d4 d5 2.Lf4 nur bis Zug 2). Abweichungs-Continuations werden ab
//    ihrem atPly-Kontext gelaufen; illegale Kontexte werden uebersprungen.
for (const line of REPERTOIRE_LINES) {
  if (addLine(line.mainMoves, line.name)) repLines++;
  for (const dev of line.deviations) {
    const chess = new Chess();
    try {
      for (let i = 0; i < dev.atPly; i++) {
        const u = line.mainMoves[i];
        chess.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
      }
      const branch = [dev.uci, ...dev.continuation];
      for (const u of branch) {
        chess.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
      }
      // Erfolgreich gelaufene Abweichung als Linie aufnehmen
      const chess2 = new Chess();
      const branchEpd = () => chess2.fen().split(' ').slice(0, 4).join(' ');
      epdSet.add(branchEpd());
      for (let i = 0; i < dev.atPly; i++) {
        const u = line.mainMoves[i];
        chess2.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
        epdSet.add(branchEpd());
        if (!nameMap.has(branchEpd())) nameMap.set(branchEpd(), { eco: 'REP', name: `${line.name} – ${dev.eco}` });
      }
      for (const u of branch) {
        chess2.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
        epdSet.add(branchEpd());
        if (!nameMap.has(branchEpd())) nameMap.set(branchEpd(), { eco: 'REP', name: `${line.name} – ${dev.eco}` });
      }
      const finalEpd = chess2.fen().split(' ').slice(0, 4).join(' ');
      if (!nameMap.has(finalEpd)) {
        nameMap.set(finalEpd, { eco: 'REP', name: `${line.name} – ${dev.eco}` });
      }
      repLines++;
    } catch {
      // Abweichung im Hauptlinien-Kontext illegal (tieferer Zweig) — skip
    }
  }
}
console.log(`Repertoire-Linien injiziert: ${repLines}`);

for (const letter of LETTERS) {
  const tsv = await loadTsv(letter);
  const lines = tsv.split('\n').slice(1).filter((l) => l.trim().length > 0);
  for (const row of lines) {
    const tabIdx = row.indexOf('\t');
    const eco = row.slice(0, tabIdx);
    const rest = row.slice(tabIdx + 1);
    const nameEnd = rest.indexOf('\t');
    const name = nameEnd === -1 ? rest : rest.slice(0, nameEnd);
    const pgn = nameEnd === -1 ? '' : rest.slice(nameEnd + 1);

    try {
      const uci = sanPgnToUci(pgn);
      parsed++;

      // Alle Zwischenstellungen als EPD sammeln (inkl. Startstellung) und
      // mit dem Linien-Namen taggen (Namens-Vererbung): jede Buchposition
      // erhaelt so die konkreteste Variante, die sie enthaelt. Kuerzere
      // Linien (a-e aufsteigend) setzen den Namen zuerst; laengere
      // Transpositions-Fortsetzungen ueberschreiben NICHT.
      const chess = new Chess();
      const walkEpd = () => chess.fen().split(' ').slice(0, 4).join(' ');
      epdSet.add(walkEpd());
      if (!nameMap.has(walkEpd())) nameMap.set(walkEpd(), { eco, name });
      for (const u of uci) {
        chess.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never });
        epdSet.add(walkEpd());
        if (!nameMap.has(walkEpd())) nameMap.set(walkEpd(), { eco, name });
      }

      // Name an ENDSTELLUNG immer setzen, falls noch frei (kann durch
      // Vererbung oben bereits belegt sein)
      const finalEpd = walkEpd();
      if (!nameMap.has(finalEpd)) {
        nameMap.set(finalEpd, { eco, name });
      }
    } catch {
      skipped++;
    }
  }
}

const epds = [...epdSet];
const names: Record<string, { eco: string; name: string }> = {};
for (const [epd, v] of nameMap) names[epd] = v;

const json = JSON.stringify({ epds, names });
writeFileSync(OUT_PATH, json, 'utf-8');

console.log(`\nEröffnungen verarbeitet: ${parsed}, übersprungen (fehlerhaft): ${skipped}`);
console.log(`Eindeutige Buch-Positionen (EPD): ${epds.length}`);
console.log(`Benannte Endstellungen: ${Object.keys(names).length}`);
console.log(`Geschrieben: ${OUT_PATH} (${(json.length / 1024 / 1024).toFixed(2)} MB)`);
