export interface ImportedGameSummary {
  id: string;
  source: "lichess" | "chesscom" | "sample";
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  result: string;
  date?: string;
  opening?: string;
  timeControl?: string;
  pgn: string;
}

export const SAMPLE_GAMES: ImportedGameSummary[] = [
  {
    id: "sample-club-tactics",
    source: "sample",
    white: "ClubPlayer (1450)",
    black: "Opponent (1480)",
    result: "0-1",
    opening: "Italian Game: Two Knights Defense",
    timeControl: "10+0",
    pgn: `[Event "Rapid Practice"]
[White "ClubPlayer"]
[Black "Opponent"]
[WhiteElo "1450"]
[BlackElo "1480"]
[Result "0-1"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. O-O d6 6. c3 O-O 7. Bg5 h6 8. Bh4 g5 9. Bg3 Bg4 10. Nbd2 Nh5 11. h3 Nxg3 12. hxg4 Nxf1 13. Qxf1 Qd7 14. Nh2 Kg7 15. Qe2 Ne7 16. Ndf1 Ng6 17. Ng3 Nf4 18. Nf5+ Qxf5 19. gxf5 Nxe2+ 20. Kf1 Nf4 0-1`,
  },
  {
    id: "sample-opera-game",
    source: "sample",
    white: "Paul Morphy",
    black: "Duke Karl / Count Isouard",
    result: "1-0",
    opening: "Philidor Defense",
    timeControl: "Classical",
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
];

export async function fetchLichessGameByUrl(input: string): Promise<string> {
  const m = input.trim().match(/lichess\.org\/([A-Za-z0-9]{8,12})/);
  if (!m) {
    throw new Error("Paste a valid Lichess game URL (e.g. https://lichess.org/abcdefgh)");
  }
  const gameId = m[1].slice(0, 8);
  const res = await fetch(
    `https://lichess.org/game/export/${gameId}?clocks=false&evals=false&opening=true`,
    { headers: { Accept: "application/x-chess-pgn" } }
  );
  if (!res.ok) {
    throw new Error(`Could not load Lichess game (${res.status})`);
  }
  return res.text();
}

export async function fetchLichessUserGames(username: string): Promise<ImportedGameSummary[]> {
  const clean = username.trim();
  if (!clean) throw new Error("Enter a Lichess username");

  const res = await fetch(
    `https://lichess.org/api/games/user/${encodeURIComponent(clean)}?max=15&pgnInJson=true&opening=true&clocks=false&evals=false`,
    { headers: { Accept: "application/x-ndjson" } }
  );
  if (!res.ok) {
    throw new Error(`Lichess user not found or unavailable (${res.status})`);
  }
  const text = await res.text();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  return lines.map((line) => {
    const g = JSON.parse(line);
    const white = g.players?.white?.user?.name || "Anonymous";
    const black = g.players?.black?.user?.name || "Anonymous";
    const result = g.winner === "white" ? "1-0" : g.winner === "black" ? "0-1" : "1/2-1/2";
    return {
      id: g.id,
      source: "lichess" as const,
      white,
      black,
      whiteElo: g.players?.white?.rating ? String(g.players.white.rating) : undefined,
      blackElo: g.players?.black?.rating ? String(g.players.black.rating) : undefined,
      result,
      date: g.createdAt ? new Date(g.createdAt).toLocaleDateString() : undefined,
      opening: g.opening?.name,
      timeControl: g.speed,
      pgn: g.pgn || "",
    };
  }).filter((g) => Boolean(g.pgn));
}

export async function fetchChessComUserGames(username: string): Promise<ImportedGameSummary[]> {
  const clean = username.trim().toLowerCase();
  if (!clean) throw new Error("Enter a Chess.com username");

  const archRes = await fetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`
  );
  if (!archRes.ok) {
    throw new Error(`Chess.com user not found (${archRes.status})`);
  }
  const archData = (await archRes.json()) as { archives?: string[] };
  const archives = archData.archives || [];
  if (!archives.length) {
    throw new Error("No public games found for this Chess.com account.");
  }

  const latestUrl = archives[archives.length - 1];
  const gamesRes = await fetch(latestUrl);
  if (!gamesRes.ok) {
    throw new Error(`Could not fetch Chess.com games (${gamesRes.status})`);
  }
  const gamesData = (await gamesRes.json()) as { games?: any[] };
  const rawGames = (gamesData.games || []).filter((g) => g.pgn && g.rules === "chess").reverse().slice(0, 15);

  return rawGames.map((g, idx) => {
    const result =
      g.white?.result === "win" ? "1-0" : g.black?.result === "win" ? "0-1" : "1/2-1/2";
    return {
      id: g.uuid || String(idx),
      source: "chesscom" as const,
      white: g.white?.username || "White",
      black: g.black?.username || "Black",
      whiteElo: g.white?.rating ? String(g.white.rating) : undefined,
      blackElo: g.black?.rating ? String(g.black.rating) : undefined,
      result,
      date: g.end_time ? new Date(g.end_time * 1000).toLocaleDateString() : undefined,
      timeControl: g.time_class,
      pgn: g.pgn,
    };
  });
}
