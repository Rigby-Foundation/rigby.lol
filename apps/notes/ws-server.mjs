import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.WS_PORT || 8095);
const DATA_DIR = path.join(process.env.DATA_DIR || "/data", "docs");
const MAX_PAYLOAD_BYTES = 1024 * 1024; // 1 MB encrypted payload cap

fs.mkdirSync(DATA_DIR, { recursive: true });

// Active collaborative rooms: docId -> { peers: Map<peerId, { ws, name, color }>, version: number }
const rooms = new Map();

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function docPath(docId) {
  return path.join(DATA_DIR, `${docId}.json`);
}

function loadSnapshot(docId) {
  try {
    const raw = fs.readFileSync(docPath(docId), "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveSnapshot(docId, snap) {
  const tmp = docPath(docId) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(snap), "utf-8");
  fs.renameSync(tmp, docPath(docId));
}

function broadcastPresence(docId) {
  const room = rooms.get(docId);
  if (!room) return;
  const peers = [];
  for (const [id, p] of room.peers.entries()) {
    peers.push({ id, name: p.name, color: p.color });
  }
  const msg = JSON.stringify({ type: "presence", peers });
  for (const p of room.peers.values()) {
    if (p.ws.readyState === 1) {
      try { p.ws.send(msg); } catch { /* ignore */ }
    }
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, activeRooms: rooms.size }));
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws/notes") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }
  const docId = (url.searchParams.get("doc") || "").trim();
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(docId)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }
  const rawName = (url.searchParams.get("name") || "Anonymous").trim().slice(0, 32);
  const rawColor = (url.searchParams.get("color") || "#FF5A1F").trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "#FF5A1F";
  const peerId = randomId(6);

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.rigbyData = { docId, peerId, name: rawName || "Anonymous", color };
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const { docId, peerId, name, color } = ws.rigbyData;
  let room = rooms.get(docId);
  if (!room) {
    const existing = loadSnapshot(docId);
    room = {
      peers: new Map(),
      version: existing?.version || 0,
      latest: existing || null,
    };
    rooms.set(docId, room);
  }

  room.peers.set(peerId, { ws, name, color });

  // Send welcome + latest encrypted snapshot immediately
  ws.send(
    JSON.stringify({
      type: "init",
      peerId,
      version: room.version,
      snapshot: room.latest,
    })
  );
  broadcastPresence(docId);

  ws.on("message", (raw) => {
    const r = rooms.get(docId);
    if (!r) return;
    let msg;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf-8"));
    } catch {
      return;
    }

    if (msg.type === "update" && typeof msg.iv === "string" && typeof msg.ct === "string") {
      if (msg.iv.length > 64 || msg.ct.length > MAX_PAYLOAD_BYTES) return;
      r.version += 1;
      const snap = {
        iv: msg.iv,
        ct: msg.ct,
        version: r.version,
        updatedAt: Date.now(),
      };
      r.latest = snap;
      try {
        saveSnapshot(docId, snap);
      } catch {
        // disk error shouldn't drop live sync
      }

      const out = JSON.stringify({
        type: "update",
        from: peerId,
        snapshot: snap,
      });
      for (const [pid, peer] of r.peers.entries()) {
        if (pid !== peerId && peer.ws.readyState === 1) {
          try { peer.ws.send(out); } catch { /* ignore */ }
        }
      }
      // Ack back to sender with canonical version
      try {
        ws.send(JSON.stringify({ type: "ack", version: r.version, updatedAt: snap.updatedAt }));
      } catch { /* ignore */ }
    } else if (msg.type === "rename" && typeof msg.name === "string") {
      const peer = r.peers.get(peerId);
      if (peer) {
        peer.name = msg.name.trim().slice(0, 32) || "Anonymous";
        broadcastPresence(docId);
      }
    }
  });

  ws.on("close", () => {
    const r = rooms.get(docId);
    if (!r) return;
    r.peers.delete(peerId);
    if (r.peers.size === 0) {
      rooms.delete(docId);
    } else {
      broadcastPresence(docId);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[rigby-notes-ws] listening on :${PORT} (data=${DATA_DIR})`);
});
