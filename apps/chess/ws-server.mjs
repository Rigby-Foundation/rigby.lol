import crypto from "node:crypto";
import http from "node:http";
import { Chess } from "chess.js";
import { Pool } from "pg";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.WS_PORT || 8093);
const SESSION_SECRET = process.env.SESSION_SECRET || "rigby-chess-dev-secret-change-in-prod";
const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://rigby:rigby@rigby-chess-postgres:5432/rigby_chess";

const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });

// --- Glicko-2 helper (matches lib/glicko2.ts) ---
const SCALE = 173.7178;
const TAU = 0.5;
const EPSILON = 0.000001;
function g(phi) {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}
function E(mu, muJ, phiJ) {
  return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}
function updateGlicko2(player, opponent, score) {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.vol;
  const muJ = (opponent.rating - 1500) / SCALE;
  const phiJ = opponent.rd / SCALE;
  const gJ = g(phiJ);
  const eVal = E(mu, muJ, phiJ);
  const v = 1 / (gJ * gJ * eVal * (1 - eVal));
  const delta = v * gJ * (score - eVal);
  const a = Math.log(sigma * sigma);
  const f = (x) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * Math.pow(phi * phi + v + ex, 2)) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * gJ * (score - eVal);
  return {
    rating: Math.max(400, Math.min(3200, Math.round((newMu * SCALE + 1500) * 10) / 10)),
    rd: Math.max(45, Math.min(350, Math.round(newPhi * SCALE * 10) / 10)),
    vol: Math.max(0.03, Math.min(0.15, newSigma)),
  };
}

// --- FairPlay behavioral analyzer (matches lib/fairplay.ts) ---
function analyzeSideFairPlay(samples) {
  const flags = [];
  if (samples.length < 8) {
    return {
      score: 0,
      status: "clean",
      timingCv: null,
      avgThinkMs: 0,
      totalTabBlurs: samples.reduce((s, x) => s + (x.tabBlurs || 0), 0),
      totalFocusLostMs: samples.reduce((s, x) => s + (x.focusLostMs || 0), 0),
      flags: ["Too few moves for statistical profiling"],
    };
  }
  const midgame = samples.filter((s) => s.ply >= 8 && !s.wasPremove && s.thinkMs > 150);
  const times = midgame.map((s) => s.thinkMs);
  const avgThinkMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  let timingCv = null;
  let score = 0;

  if (times.length >= 10 && avgThinkMs >= 2000) {
    const variance = times.reduce((sum, x) => sum + Math.pow(x - avgThinkMs, 2), 0) / times.length;
    timingCv = avgThinkMs > 0 ? Math.sqrt(variance) / avgThinkMs : null;
    if (timingCv !== null && timingCv < 0.24 && avgThinkMs >= 2500 && avgThinkMs <= 12000) {
      score += 36;
      flags.push(`Metronome timing pattern (CV ${timingCv.toFixed(2)}, avg ${(avgThinkMs / 1000).toFixed(1)}s)`);
    } else if (timingCv !== null && timingCv < 0.34 && avgThinkMs >= 2500) {
      score += 16;
      flags.push(`Unusually uniform move cadence (CV ${timingCv.toFixed(2)})`);
    }
  }

  const forced = midgame.filter((m) => m.legalMoves <= 4);
  const complex = midgame.filter((m) => m.legalMoves >= 28);
  if (forced.length >= 3 && complex.length >= 5) {
    const avgF = forced.reduce((a, b) => a + b.thinkMs, 0) / forced.length;
    const avgC = complex.reduce((a, b) => a + b.thinkMs, 0) / complex.length;
    if (avgF > 2200 && avgC > 0 && avgF / avgC > 0.85) {
      score += 18;
      flags.push(`Equal think time on forced (${(avgF / 1000).toFixed(1)}s) and complex (${(avgC / 1000).toFixed(1)}s) moves`);
    }
  }

  const totalTabBlurs = samples.reduce((s, x) => s + (x.tabBlurs || 0), 0);
  const totalFocusLostMs = samples.reduce((s, x) => s + (x.focusLostMs || 0), 0);
  const blurMoves = midgame.filter((m) => m.tabBlurs > 0).length;
  const blurRatio = midgame.length ? blurMoves / midgame.length : 0;
  if (blurMoves >= 5 && blurRatio >= 0.35) {
    score += 38;
    flags.push(`Repeated tab switching before moves (${blurMoves}/${midgame.length} moves)`);
  } else if (blurMoves >= 3 && blurRatio >= 0.18) {
    score += 18;
    flags.push(`Frequent tab focus loss (${totalTabBlurs} blurs)`);
  }

  const finalScore = Math.min(100, Math.round(score));
  const status = finalScore >= 65 ? "flagged" : finalScore >= 32 ? "watch" : "clean";
  if (flags.length === 0) flags.push("Natural move timing and focus profile");

  return {
    score: finalScore,
    status,
    timingCv,
    avgThinkMs: Math.round(avgThinkMs),
    totalTabBlurs,
    totalFocusLostMs: Math.round(totalFocusLostMs),
    flags,
  };
}

function classifyCategory(initialMs, incrementMs) {
  const est = initialMs / 1000 + 40 * (incrementMs / 1000);
  if (est < 180) return "bullet";
  if (est < 480) return "blitz";
  if (est < 1500) return "rapid";
  return "classical";
}

function verifyCookieSession(cookieHeader) {
  const match = (cookieHeader || "").match(/(?:^|;\s*)rigby_chess_sess=([^;]+)/);
  if (!match) return null;
  const token = decodeURIComponent(match[1]);
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return String(parsed.uid);
  } catch {
    return null;
  }
}

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("base64url");
}

// --- In-memory realtime state ---
const clients = new Set();
const queue = []; // { ws, timeControl, initialMs, incrementMs, rated, category, joinedAt }
const games = new Map(); // gameId -> LiveGame

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }
}

function serializeGame(g) {
  const now = Date.now();
  let whiteMs = g.whiteMs;
  let blackMs = g.blackMs;
  if (g.status === "playing" && g.moves.length >= 2 && g.lastMoveAt) {
    const elapsed = now - g.lastMoveAt;
    if (g.chess.turn() === "w") whiteMs = Math.max(0, whiteMs - elapsed);
    else blackMs = Math.max(0, blackMs - elapsed);
  }
  return {
    id: g.id,
    category: g.category,
    timeControl: g.timeControl,
    initialMs: g.initialMs,
    incrementMs: g.incrementMs,
    rated: g.rated,
    status: g.status, // waiting | playing | finished | aborted
    result: g.result,
    termination: g.termination,
    fen: g.chess.fen(),
    pgn: g.chess.pgn(),
    turn: g.chess.turn(),
    moves: g.moves,
    white: g.white ? { id: g.white.userId, name: g.white.username, rating: g.white.rating, connected: g.white.connected } : null,
    black: g.black ? { id: g.black.userId, name: g.black.username, rating: g.black.rating, connected: g.black.connected } : null,
    whiteMs: Math.round(whiteMs),
    blackMs: Math.round(blackMs),
    whiteRatingDelta: g.whiteRatingDelta || 0,
    blackRatingDelta: g.blackRatingDelta || 0,
    drawOfferBy: g.drawOfferBy,
    takebackOfferBy: g.takebackOfferBy,
    rematchBy: g.rematchBy,
    rematchGameId: g.rematchGameId,
    spectators: g.spectators.size,
    chat: g.chat.slice(-40),
    fairplay: g.fairplaySummary || null,
  };
}

function broadcastGame(g) {
  const state = serializeGame(g);
  const msg = { type: "game-state", game: state };
  if (g.white?.ws) send(g.white.ws, msg);
  if (g.black?.ws) send(g.black.ws, msg);
  for (const s of g.spectators) send(s, msg);
}

function broadcastLobby() {
  const liveGames = [];
  for (const g of games.values()) {
    if (g.status === "playing" || g.status === "waiting") {
      liveGames.push({
        id: g.id,
        status: g.status,
        category: g.category,
        timeControl: g.timeControl,
        rated: g.rated,
        whiteName: g.white?.username || "Open seat",
        blackName: g.black?.username || "Open seat",
        whiteRating: g.white?.rating || null,
        blackRating: g.black?.rating || null,
        plies: g.moves.length,
        spectators: g.spectators.size,
      });
    }
  }
  const msg = {
    type: "lobby-state",
    onlineCount: clients.size,
    queueCount: queue.length,
    liveGames: liveGames.slice(0, 20),
  };
  for (const ws of clients) {
    if (ws.chessMeta?.inLobby) send(ws, msg);
  }
}

function createLiveGame({ timeControl, initialMs, incrementMs, rated, whitePlayer, blackPlayer }) {
  const id = randomId(6);
  const category = classifyCategory(initialMs, incrementMs);
  const chess = new Chess();
  const status = whitePlayer && blackPlayer ? "playing" : "waiting";

  const game = {
    id,
    category,
    timeControl,
    initialMs,
    incrementMs,
    rated: Boolean(rated && whitePlayer?.userId && blackPlayer?.userId),
    status,
    result: "*",
    termination: "",
    chess,
    moves: [], // { san, uci, from, to, fen, clockMs }
    telemetry: { w: [], b: [] },
    white: whitePlayer,
    black: blackPlayer,
    whiteMs: initialMs,
    blackMs: initialMs,
    lastMoveAt: status === "playing" ? Date.now() : null,
    whiteRatingDelta: 0,
    blackRatingDelta: 0,
    drawOfferBy: null,
    takebackOfferBy: null,
    rematchBy: null,
    rematchGameId: null,
    spectators: new Set(),
    chat: [],
    fairplaySummary: null,
    createdAt: Date.now(),
    persisted: false,
  };

  games.set(id, game);
  return game;
}

async function persistFinishedGame(g) {
  if (g.persisted) return;
  g.persisted = true;

  const whiteFp = analyzeSideFairPlay(g.telemetry.w);
  const blackFp = analyzeSideFairPlay(g.telemetry.b);
  g.fairplaySummary = { white: whiteFp, black: blackFp };

  let whiteDelta = 0;
  let blackDelta = 0;
  const colPrefix = g.category; // bullet | blitz | rapid | classical

  try {
    if (g.rated && g.status === "finished" && g.white?.userId && g.black?.userId && g.white.userId !== g.black.userId) {
      const wRes = await pool.query(
        `SELECT ${colPrefix}_rating AS r, ${colPrefix}_rd AS rd, ${colPrefix}_vol AS vol FROM users WHERE id = $1`,
        [g.white.userId]
      );
      const bRes = await pool.query(
        `SELECT ${colPrefix}_rating AS r, ${colPrefix}_rd AS rd, ${colPrefix}_vol AS vol FROM users WHERE id = $1`,
        [g.black.userId]
      );
      if (wRes.rows[0] && bRes.rows[0]) {
        const wp = { rating: Number(wRes.rows[0].r), rd: Number(wRes.rows[0].rd), vol: Number(wRes.rows[0].vol) };
        const bp = { rating: Number(bRes.rows[0].r), rd: Number(bRes.rows[0].rd), vol: Number(bRes.rows[0].vol) };
        const wScore = g.result === "1-0" ? 1 : g.result === "0-1" ? 0 : 0.5;
        const bScore = 1 - wScore;

        const nextW = updateGlicko2(wp, bp, wScore);
        const nextB = updateGlicko2(bp, wp, bScore);
        whiteDelta = Math.round((nextW.rating - wp.rating) * 10) / 10;
        blackDelta = Math.round((nextB.rating - bp.rating) * 10) / 10;
        g.whiteRatingDelta = whiteDelta;
        g.blackRatingDelta = blackDelta;

        await pool.query(
          `UPDATE users SET ${colPrefix}_rating = $1, ${colPrefix}_rd = $2, ${colPrefix}_vol = $3,
                            fairplay_score = GREATEST(fairplay_score, $4)
           WHERE id = $5`,
          [nextW.rating, nextW.rd, nextW.vol, whiteFp.score, g.white.userId]
        );
        await pool.query(
          `UPDATE users SET ${colPrefix}_rating = $1, ${colPrefix}_rd = $2, ${colPrefix}_vol = $3,
                            fairplay_score = GREATEST(fairplay_score, $4)
           WHERE id = $5`,
          [nextB.rating, nextB.rd, nextB.vol, blackFp.score, g.black.userId]
        );
      }
    }

    if (g.status === "finished" && g.moves.length >= 2) {
      g.chess.setHeader("Event", `Rigby Chess ${g.rated ? "Rated" : "Casual"} ${g.category}`);
      g.chess.setHeader("Site", "https://chess.rigby.lol");
      g.chess.setHeader("Date", new Date().toISOString().slice(0, 10).replace(/-/g, "."));
      g.chess.setHeader("White", g.white?.username || "Guest");
      g.chess.setHeader("Black", g.black?.username || "Guest");
      if (g.white?.rating) g.chess.setHeader("WhiteElo", String(Math.round(g.white.rating)));
      if (g.black?.rating) g.chess.setHeader("BlackElo", String(Math.round(g.black.rating)));
      g.chess.setHeader("TimeControl", g.timeControl);
      g.chess.setHeader("Result", g.result);

      await pool.query(
        `INSERT INTO games (
          id, mode, category, time_control, initial_ms, increment_ms, rated, status,
          result, termination, white_id, black_id, white_name, black_name,
          white_rating_before, black_rating_before, white_rating_delta, black_rating_delta,
          pgn, final_fen, moves_json, telemetry_json,
          white_fairplay_score, black_fairplay_score, fairplay_notes_json
        ) VALUES (
          $1, 'online', $2, $3, $4, $5, $6, 'finished',
          $7, $8, $9, $10, $11, $12,
          $13, $14, $15, $16,
          $17, $18, $19::jsonb, $20::jsonb,
          $21, $22, $23::jsonb
        ) ON CONFLICT (id) DO NOTHING`,
        [
          g.id,
          g.category,
          g.timeControl,
          g.initialMs,
          g.incrementMs,
          g.rated,
          g.result,
          g.termination,
          g.white?.userId || null,
          g.black?.userId || null,
          g.white?.username || "Guest",
          g.black?.username || "Guest",
          g.white?.rating || null,
          g.black?.rating || null,
          whiteDelta,
          blackDelta,
          g.chess.pgn(),
          g.chess.fen(),
          JSON.stringify(g.moves),
          JSON.stringify(g.telemetry),
          whiteFp.score,
          blackFp.score,
          JSON.stringify({ white: whiteFp, black: blackFp }),
        ]
      );
    }
  } catch (err) {
    console.error("Failed to persist game:", err);
  }
  broadcastGame(g);
  broadcastLobby();
}

function finishGame(g, result, termination) {
  if (g.status === "finished" || g.status === "aborted") return;
  g.status = termination === "aborted" ? "aborted" : "finished";
  g.result = result;
  g.termination = termination;
  g.drawOfferBy = null;
  g.takebackOfferBy = null;
  persistFinishedGame(g);
}

// Clock timeout monitor (every 200ms) + stale room cleanup
setInterval(() => {
  const now = Date.now();
  for (const [id, g] of games.entries()) {
    if (g.status === "playing" && g.moves.length >= 2 && g.lastMoveAt) {
      const elapsed = now - g.lastMoveAt;
      const turn = g.chess.turn();
      if (turn === "w" && g.whiteMs - elapsed <= 0) {
        g.whiteMs = 0;
        finishGame(g, "0-1", "timeout");
      } else if (turn === "b" && g.blackMs - elapsed <= 0) {
        g.blackMs = 0;
        finishGame(g, "1-0", "timeout");
      }
    }
    // Clean up finished rooms older than 20 minutes with nobody attached
    if ((g.status === "finished" || g.status === "aborted") && now - g.createdAt > 20 * 60_000) {
      if (!g.white?.connected && !g.black?.connected && g.spectators.size === 0) {
        games.delete(id);
      }
    }
  }
}, 200);

function tryMatchQueue() {
  for (let i = 0; i < queue.length; i++) {
    for (let j = i + 1; j < queue.length; j++) {
      const a = queue[i];
      const b = queue[j];
      if (a.ws === b.ws) continue;
      if (a.ws.chessMeta.seatKey && a.ws.chessMeta.seatKey === b.ws.chessMeta.seatKey) continue;
      if (a.timeControl !== b.timeControl || a.rated !== b.rated) continue;

      queue.splice(j, 1);
      queue.splice(i, 1);

      const aIsWhite = Math.random() < 0.5;
      const pA = {
        ws: a.ws,
        seatKey: a.ws.chessMeta.seatKey,
        userId: a.ws.chessMeta.userId,
        username: a.ws.chessMeta.username,
        rating: a.ws.chessMeta.ratings[a.category] || 1500,
        connected: true,
      };
      const pB = {
        ws: b.ws,
        seatKey: b.ws.chessMeta.seatKey,
        userId: b.ws.chessMeta.userId,
        username: b.ws.chessMeta.username,
        rating: b.ws.chessMeta.ratings[b.category] || 1500,
        connected: true,
      };

      const g = createLiveGame({
        timeControl: a.timeControl,
        initialMs: a.initialMs,
        incrementMs: a.incrementMs,
        rated: a.rated,
        whitePlayer: aIsWhite ? pA : pB,
        blackPlayer: aIsWhite ? pB : pA,
      });

      a.ws.chessMeta.inLobby = false;
      b.ws.chessMeta.inLobby = false;
      a.ws.chessMeta.gameId = g.id;
      b.ws.chessMeta.gameId = g.id;

      send(a.ws, { type: "match-found", gameId: g.id, color: aIsWhite ? "w" : "b" });
      send(b.ws, { type: "match-found", gameId: g.id, color: aIsWhite ? "b" : "w" });
      broadcastGame(g);
      broadcastLobby();
      return true;
    }
  }
  return false;
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, online: clients.size, games: games.size, queue: queue.length }));
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", async (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws/chess") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  const rawGuestId = (url.searchParams.get("guestId") || "").trim();
  const guestId = /^[A-Za-z0-9_-]{8,40}$/.test(rawGuestId) ? rawGuestId : randomId(8);
  const guestTag = crypto.createHash("sha256").update(guestId).digest("hex").slice(0, 4).toUpperCase();

  let userId = null;
  let username = `Guest-${guestTag}`;
  let ratings = { bullet: 1500, blitz: 1500, rapid: 1500, classical: 1500 };

  const uid = verifyCookieSession(req.headers.cookie);
  if (uid) {
    try {
      const r = await pool.query(
        `SELECT id, username, bullet_rating, blitz_rating, rapid_rating, classical_rating FROM users WHERE id = $1`,
        [uid]
      );
      if (r.rows[0]) {
        userId = r.rows[0].id;
        username = r.rows[0].username;
        ratings = {
          bullet: Number(r.rows[0].bullet_rating),
          blitz: Number(r.rows[0].blitz_rating),
          rapid: Number(r.rows[0].rapid_rating),
          classical: Number(r.rows[0].classical_rating),
        };
      }
    } catch {
      // fallback guest
    }
  }

  const seatKey = userId ? `u:${userId}` : `g:${guestId}`;

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.chessMeta = { userId, guestId, seatKey, username, ratings, inLobby: false, gameId: null };
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  clients.add(ws);
  send(ws, {
    type: "welcome",
    userId: ws.chessMeta.userId,
    username: ws.chessMeta.username,
    ratings: ws.chessMeta.ratings,
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf-8"));
    } catch {
      return;
    }

    if (msg.type === "join-lobby") {
      ws.chessMeta.inLobby = true;
      broadcastLobby();
      return;
    }

    if (msg.type === "join-queue") {
      // Remove any existing queue entry for this socket
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].ws === ws) queue.splice(i, 1);
      }
      const initialMs = Math.max(30_000, Math.min(3600_000, Number(msg.initialMs) || 180_000));
      const incrementMs = Math.max(0, Math.min(60_000, Number(msg.incrementMs) || 0));
      const timeControl = String(msg.timeControl || `${Math.round(initialMs / 60000)}+${Math.round(incrementMs / 1000)}`);
      const rated = Boolean(msg.rated && ws.chessMeta.userId);
      const category = classifyCategory(initialMs, incrementMs);

      queue.push({ ws, timeControl, initialMs, incrementMs, rated, category, joinedAt: Date.now() });
      send(ws, { type: "queue-joined", timeControl, rated });
      if (!tryMatchQueue()) broadcastLobby();
      return;
    }

    if (msg.type === "leave-queue") {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].ws === ws) queue.splice(i, 1);
      }
      send(ws, { type: "queue-left" });
      broadcastLobby();
      return;
    }

    if (msg.type === "create-challenge") {
      const initialMs = Math.max(30_000, Math.min(3600_000, Number(msg.initialMs) || 300_000));
      const incrementMs = Math.max(0, Math.min(60_000, Number(msg.incrementMs) || 0));
      const timeControl = String(msg.timeControl || `${Math.round(initialMs / 60000)}+${Math.round(incrementMs / 1000)}`);
      const category = classifyCategory(initialMs, incrementMs);
      const rated = Boolean(msg.rated && ws.chessMeta.userId);
      const pref = msg.colorPref === "w" ? "w" : msg.colorPref === "b" ? "b" : Math.random() < 0.5 ? "w" : "b";

      const creator = {
        ws,
        seatKey: ws.chessMeta.seatKey,
        userId: ws.chessMeta.userId,
        username: ws.chessMeta.username,
        rating: ws.chessMeta.ratings[category] || 1500,
        connected: true,
      };
      const g = createLiveGame({
        timeControl,
        initialMs,
        incrementMs,
        rated,
        whitePlayer: pref === "w" ? creator : null,
        blackPlayer: pref === "b" ? creator : null,
      });
      ws.chessMeta.gameId = g.id;
      send(ws, { type: "challenge-created", gameId: g.id, color: pref });
      broadcastLobby();
      return;
    }

    if (msg.type === "join-game") {
      const g = games.get(String(msg.gameId || ""));
      if (!g) {
        send(ws, { type: "game-not-found", gameId: msg.gameId });
        return;
      }
      ws.chessMeta.gameId = g.id;

      // Reconnect existing seated player by seatKey (logged-in userId OR persistent guestId) or socket
      const mySeatKey = ws.chessMeta.seatKey;
      let myColor = null;

      if (g.white && ((mySeatKey && g.white.seatKey === mySeatKey) || g.white.ws === ws)) {
        g.white.ws = ws;
        g.white.connected = true;
        myColor = "w";
      } else if (g.black && ((mySeatKey && g.black.seatKey === mySeatKey) || g.black.ws === ws)) {
        g.black.ws = ws;
        g.black.connected = true;
        myColor = "b";
      } else if (g.status === "waiting") {
        // Claim the open seat!
        const joiner = {
          ws,
          seatKey: ws.chessMeta.seatKey,
          userId: ws.chessMeta.userId,
          username: ws.chessMeta.username,
          rating: ws.chessMeta.ratings[g.category] || 1500,
          connected: true,
        };
        if (!g.white) {
          g.white = joiner;
          myColor = "w";
        } else if (!g.black) {
          g.black = joiner;
          myColor = "b";
        }
        if (g.white && g.black) {
          g.status = "playing";
          g.rated = Boolean(g.rated && g.white.userId && g.black.userId && g.white.userId !== g.black.userId);
          g.lastMoveAt = Date.now();
        }
      } else {
        g.spectators.add(ws);
      }

      send(ws, { type: "joined-game", gameId: g.id, color: myColor });
      broadcastGame(g);
      broadcastLobby();
      return;
    }

    const g = games.get(String(msg.gameId || ws.chessMeta.gameId || ""));
    if (!g) return;
    const isWhite = g.white?.ws === ws;
    const isBlack = g.black?.ws === ws;
    const myColor = isWhite ? "w" : isBlack ? "b" : null;

    if (msg.type === "chat" && typeof msg.text === "string") {
      const text = msg.text.trim().slice(0, 200);
      if (!text) return;
      g.chat.push({
        id: randomId(4),
        sender: ws.chessMeta.username,
        text,
        ts: Date.now(),
      });
      broadcastGame(g);
      return;
    }

    if (!myColor) return; // Spectators cannot send game actions

    if (msg.type === "move" && g.status === "playing") {
      if (g.chess.turn() !== myColor) {
        send(ws, { type: "error", error: "Not your turn" });
        return;
      }

      const now = Date.now();
      const legalCountBefore = g.chess.moves().length;
      const elapsed = g.moves.length >= 2 && g.lastMoveAt ? now - g.lastMoveAt : 0;

      if (myColor === "w") {
        if (g.whiteMs - elapsed <= 0) {
          g.whiteMs = 0;
          finishGame(g, "0-1", "timeout");
          return;
        }
      } else {
        if (g.blackMs - elapsed <= 0) {
          g.blackMs = 0;
          finishGame(g, "1-0", "timeout");
          return;
        }
      }

      let move;
      try {
        move = g.chess.move({
          from: msg.from,
          to: msg.to,
          promotion: msg.promotion || undefined,
        });
      } catch {
        move = null;
      }
      if (!move) {
        send(ws, { type: "illegal-move" });
        return;
      }

      if (g.moves.length >= 2) {
        if (myColor === "w") g.whiteMs = Math.max(0, g.whiteMs - elapsed) + g.incrementMs;
        else g.blackMs = Math.max(0, g.blackMs - elapsed) + g.incrementMs;
      }
      g.lastMoveAt = now;
      g.drawOfferBy = null;
      g.takebackOfferBy = null;

      const ply = g.moves.length;
      const tel = msg.telemetry || {};
      g.telemetry[myColor].push({
        ply,
        color: myColor,
        thinkMs: Math.round(elapsed),
        tabBlurs: Math.max(0, Math.min(20, Number(tel.tabBlurs) || 0)),
        focusLostMs: Math.max(0, Math.min(600_000, Number(tel.focusLostMs) || 0)),
        isCapture: Boolean(move.captured),
        legalMoves: legalCountBefore,
        wasPremove: Boolean(tel.wasPremove),
      });

      g.moves.push({
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion || ""}`,
        from: move.from,
        to: move.to,
        fen: g.chess.fen(),
        clockMs: Math.round(myColor === "w" ? g.whiteMs : g.blackMs),
      });

      if (g.chess.isCheckmate()) {
        finishGame(g, myColor === "w" ? "1-0" : "0-1", "checkmate");
      } else if (g.chess.isStalemate()) {
        finishGame(g, "1/2-1/2", "stalemate");
      } else if (g.chess.isThreefoldRepetition()) {
        finishGame(g, "1/2-1/2", "repetition");
      } else if (g.chess.isInsufficientMaterial()) {
        finishGame(g, "1/2-1/2", "insufficient");
      } else if (g.chess.isDraw()) {
        finishGame(g, "1/2-1/2", "50-move");
      } else {
        broadcastGame(g);
      }
      return;
    }

    if (msg.type === "abort" && g.status === "playing" && g.moves.length < 2) {
      finishGame(g, "*", "aborted");
      return;
    }

    if (msg.type === "resign" && g.status === "playing") {
      finishGame(g, myColor === "w" ? "0-1" : "1-0", "resignation");
      return;
    }

    if (msg.type === "offer-draw" && g.status === "playing") {
      g.drawOfferBy = myColor;
      broadcastGame(g);
      return;
    }

    if (msg.type === "accept-draw" && g.status === "playing" && g.drawOfferBy && g.drawOfferBy !== myColor) {
      finishGame(g, "1/2-1/2", "agreement");
      return;
    }

    if (msg.type === "decline-draw" && g.status === "playing") {
      g.drawOfferBy = null;
      broadcastGame(g);
      return;
    }

    if (msg.type === "offer-takeback" && g.status === "playing" && g.moves.length >= 1) {
      g.takebackOfferBy = myColor;
      broadcastGame(g);
      return;
    }

    if (msg.type === "accept-takeback" && g.status === "playing" && g.takebackOfferBy && g.takebackOfferBy !== myColor) {
      const undone = g.chess.undo();
      if (undone) {
        g.moves.pop();
        g.telemetry[undone.color].pop();
      }
      g.takebackOfferBy = null;
      g.lastMoveAt = Date.now();
      broadcastGame(g);
      return;
    }

    if (msg.type === "decline-takeback") {
      g.takebackOfferBy = null;
      broadcastGame(g);
      return;
    }

    if (msg.type === "rematch" && (g.status === "finished" || g.status === "aborted")) {
      if (g.rematchBy && g.rematchBy !== myColor && g.white && g.black) {
        // Swap colors for rematch!
        const nextGame = createLiveGame({
          timeControl: g.timeControl,
          initialMs: g.initialMs,
          incrementMs: g.incrementMs,
          rated: g.rated,
          whitePlayer: { ...g.black, connected: Boolean(g.black.ws?.readyState === 1) },
          blackPlayer: { ...g.white, connected: Boolean(g.white.ws?.readyState === 1) },
        });
        g.rematchGameId = nextGame.id;
        broadcastGame(g);
        if (g.white.ws) send(g.white.ws, { type: "rematch-started", gameId: nextGame.id });
        if (g.black.ws) send(g.black.ws, { type: "rematch-started", gameId: nextGame.id });
      } else {
        g.rematchBy = myColor;
        broadcastGame(g);
      }
    }
  });

  ws.on("close", () => {
    clients.delete(ws);
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].ws === ws) queue.splice(i, 1);
    }
    if (ws.chessMeta.gameId) {
      const g = games.get(ws.chessMeta.gameId);
      if (g) {
        if (g.white?.ws === ws) g.white.connected = false;
        if (g.black?.ws === ws) g.black.connected = false;
        g.spectators.delete(ws);
        broadcastGame(g);
      }
    }
    broadcastLobby();
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Rigby Chess realtime WebSocket server listening on ws://0.0.0.0:${PORT}/ws/chess`);
});
