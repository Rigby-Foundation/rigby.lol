export interface OpeningMatch {
  eco: string;
  name: string;
  plyCount: number;
}

// Curated ECO opening book keyed by space-separated UCI moves (most specific match wins)
const OPENINGS: [string, string, string][] = [
  // e4 openings
  ["e2e4", "B00", "King's Pawn Opening"],
  ["e2e4 e7e5", "C20", "Open Game"],
  ["e2e4 e7e5 g1f3", "C40", "King's Knight Opening"],
  ["e2e4 e7e5 g1f3 b8c6", "C44", "King's Knight Opening"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5", "C60", "Ruy Lopez"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5 a7a6", "C70", "Ruy Lopez: Morphy Defense"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6", "C78", "Ruy Lopez: Morphy Defense"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7", "C84", "Ruy Lopez: Closed"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6", "C68", "Ruy Lopez: Exchange Variation"],
  ["e2e4 e7e5 g1f3 b8c6 f1b5 g8f6", "C65", "Ruy Lopez: Berlin Defense"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4", "C50", "Italian Game"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4 f8c5", "C50", "Italian Game: Giuoco Piano"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3", "C53", "Giuoco Piano: Main Line"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4", "C51", "Evans Gambit"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4 g8f6", "C55", "Italian Game: Two Knights Defense"],
  ["e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5", "C57", "Two Knights Defense: Fried Liver Attack"],
  ["e2e4 e7e5 g1f3 b8c6 d2d4", "C45", "Scotch Game"],
  ["e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4", "C45", "Scotch Game"],
  ["e2e4 e7e5 g1f3 b8c6 b1c3 g8f6", "C47", "Four Knights Game"],
  ["e2e4 e7e5 g1f3 g8f6", "C42", "Petrov's Defense"],
  ["e2e4 e7e5 g1f3 d7d6", "C41", "Philidor Defense"],
  ["e2e4 e7e5 b1c3", "C25", "Vienna Game"],
  ["e2e4 e7e5 b1c3 g8f6 f2f4", "C29", "Vienna Gambit"],
  ["e2e4 e7e5 f2f4", "C30", "King's Gambit"],
  ["e2e4 e7e5 f2f4 e5f4", "C33", "King's Gambit Accepted"],
  ["e2e4 e7e5 f1c4", "C23", "Bishop's Opening"],
  ["e2e4 e7e5 d2d4 e5d4", "C21", "Center Game"],

  // Sicilian Defense
  ["e2e4 c7c5", "B20", "Sicilian Defense"],
  ["e2e4 c7c5 g1f3", "B27", "Sicilian Defense"],
  ["e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3", "B56", "Sicilian Defense: Open"],
  ["e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6", "B90", "Sicilian Defense: Najdorf Variation"],
  ["e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6", "B70", "Sicilian Defense: Dragon Variation"],
  ["e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 b8c6", "B56", "Sicilian Defense: Classical Variation"],
  ["e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4", "B32", "Sicilian Defense: Open"],
  ["e2e4 c7c5 g1f3 b8c6 f1b5", "B30", "Sicilian Defense: Rossolimo Variation"],
  ["e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4", "B40", "Sicilian Defense: Kan / Taimanov"],
  ["e2e4 c7c5 b1c3", "B23", "Sicilian Defense: Closed"],
  ["e2e4 c7c5 c2c3", "B22", "Sicilian Defense: Alapin Variation"],
  ["e2e4 c7c5 d2d4 c5d4 c2c3", "B21", "Sicilian Defense: Smith-Morra Gambit"],

  // French, Caro-Kann, Scandinavian, Pirc, Alekhine
  ["e2e4 e7e6", "C00", "French Defense"],
  ["e2e4 e7e6 d2d4 d7d5", "C00", "French Defense"],
  ["e2e4 e7e6 d2d4 d7d5 b1c3", "C10", "French Defense: Classical / Winawer"],
  ["e2e4 e7e6 d2d4 d7d5 b1d2", "C03", "French Defense: Tarrasch Variation"],
  ["e2e4 e7e6 d2d4 d7d5 e4e5", "C02", "French Defense: Advance Variation"],
  ["e2e4 e7e6 d2d4 d7d5 e4d5 e6d5", "C01", "French Defense: Exchange Variation"],
  ["e2e4 c7c6", "B10", "Caro-Kann Defense"],
  ["e2e4 c7c6 d2d4 d7d5", "B12", "Caro-Kann Defense"],
  ["e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4", "B15", "Caro-Kann Defense: Classical"],
  ["e2e4 c7c6 d2d4 d7d5 e4e5", "B12", "Caro-Kann Defense: Advance Variation"],
  ["e2e4 c7c6 d2d4 d7d5 e4d5 c6d5", "B13", "Caro-Kann Defense: Exchange Variation"],
  ["e2e4 d7d5", "B01", "Scandinavian Defense"],
  ["e2e4 d7d5 e4d5 d8d5", "B01", "Scandinavian Defense: Mieses-Kotroc"],
  ["e2e4 d7d5 e4d5 g8f6", "B01", "Scandinavian Defense: Modern Variation"],
  ["e2e4 d7d6 d2d4 g8f6 b1c3 g7g6", "B07", "Pirc Defense"],
  ["e2e4 g7g6", "B06", "Modern Defense"],
  ["e2e4 g8f6", "B02", "Alekhine's Defense"],

  // d4 openings
  ["d2d4", "A40", "Queen's Pawn Opening"],
  ["d2d4 d7d5", "D00", "Closed Game"],
  ["d2d4 d7d5 c2c4", "D06", "Queen's Gambit"],
  ["d2d4 d7d5 c2c4 e7e6", "D30", "Queen's Gambit Declined"],
  ["d2d4 d7d5 c2c4 e7e6 b1c3 g8f6", "D35", "Queen's Gambit Declined"],
  ["d2d4 d7d5 c2c4 d5c4", "D20", "Queen's Gambit Accepted"],
  ["d2d4 d7d5 c2c4 c7c6", "D10", "Slav Defense"],
  ["d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 e7e6", "D43", "Semi-Slav Defense"],
  ["d2d4 d7d5 c1f4", "D00", "London System"],
  ["d2d4 g8f6 c1f4", "A45", "London System"],
  ["d2d4 d7d5 g1f3 g8f6 c1f4", "D02", "London System"],
  ["d2d4 g8f6", "A45", "Indian Defense"],
  ["d2d4 g8f6 c2c4", "A50", "Indian Defense"],
  ["d2d4 g8f6 c2c4 g7g6 b1c3 f8g7", "E60", "King's Indian Defense"],
  ["d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6", "E60", "King's Indian Defense"],
  ["d2d4 g8f6 c2c4 g7g6 b1c3 d7d5", "D80", "Grünfeld Defense"],
  ["d2d4 g8f6 c2c4 e7e6 b1c3 f8b4", "E20", "Nimzo-Indian Defense"],
  ["d2d4 g8f6 c2c4 e7e6 g1f3 b7b6", "E12", "Queen's Indian Defense"],
  ["d2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2", "E01", "Catalan Opening"],
  ["d2d4 g8f6 c2c4 c7c5 d4d5", "A60", "Benoni Defense"],
  ["d2d4 g8f6 c2c4 c7c5 d4d5 b7b5", "A57", "Benko Gambit"],
  ["d2d4 f7f5", "A80", "Dutch Defense"],
  ["d2d4 g8f6 c1g5", "A45", "Trompowsky Attack"],

  // Flank openings
  ["c2c4", "A10", "English Opening"],
  ["c2c4 e7e5", "A20", "English Opening: Reversed Sicilian"],
  ["c2c4 c7c5", "A30", "English Opening: Symmetrical Variation"],
  ["g1f3", "A04", "Réti Opening"],
  ["g1f3 d7d5 c2c4", "A09", "Réti Opening"],
  ["f2f4", "A02", "Bird's Opening"],
  ["b2b3", "A01", "Nimzo-Larsen Attack"],
  ["g2g3", "A00", "King's Fianchetto Opening"],
];

const OPENING_MAP = new Map<string, { eco: string; name: string }>();
for (const [uciSeq, eco, name] of OPENINGS) {
  OPENING_MAP.set(uciSeq, { eco, name });
}

export function detectOpeningAtPly(uciMoves: string[], plyIndex: number): OpeningMatch | null {
  let best: OpeningMatch | null = null;
  let seq = "";
  const maxPly = Math.min(uciMoves.length, plyIndex + 1, 16);
  for (let i = 0; i < maxPly; i++) {
    seq = i === 0 ? uciMoves[i] : `${seq} ${uciMoves[i]}`;
    const hit = OPENING_MAP.get(seq);
    if (hit) {
      best = { eco: hit.eco, name: hit.name, plyCount: i + 1 };
    }
  }
  return best;
}

export function isBookPly(uciMoves: string[], plyIndex: number): OpeningMatch | null {
  if (plyIndex >= 14) return null;
  const seq = uciMoves.slice(0, plyIndex + 1).join(" ");
  const hit = OPENING_MAP.get(seq);
  if (hit) {
    return { eco: hit.eco, name: hit.name, plyCount: plyIndex + 1 };
  }
  return null;
}
