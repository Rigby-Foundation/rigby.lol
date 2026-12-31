import crypto from "node:crypto";
import http from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.WS_PORT || 8096);
const MAX_PEERS_PER_ROOM = 12;

// roomId -> Map<peerId, { ws, name, micMuted, camOff, screenSharing, handRaised }>
const rooms = new Map();

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function sendSafe(ws, payload) {
  if (ws && ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/health") {
    let totalPeers = 0;
    for (const r of rooms.values()) totalPeers += r.size;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, peers: totalPeers }));
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws/meet") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }
  const roomId = (url.searchParams.get("room") || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,40}$/.test(roomId)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }
  const existing = rooms.get(roomId);
  if (existing && existing.size >= MAX_PEERS_PER_ROOM) {
    socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
    socket.destroy();
    return;
  }
  const name = (url.searchParams.get("name") || "Guest").trim().slice(0, 32) || "Guest";
  const micMuted = url.searchParams.get("muted") === "1";
  const camOff = url.searchParams.get("camOff") === "1";
  const peerId = randomId(6);

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.rigbyMeet = { roomId, peerId, name, micMuted, camOff };
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const { roomId, peerId, name, micMuted, camOff } = ws.rigbyMeet;
  let room = rooms.get(roomId);
  if (!room) {
    room = new Map();
    rooms.set(roomId, room);
  }

  // Snapshot existing peers for the newcomer (newcomer initiates offers to existing peers)
  const existingPeers = [];
  for (const [id, p] of room.entries()) {
    existingPeers.push({
      peerId: id,
      name: p.name,
      micMuted: p.micMuted,
      camOff: p.camOff,
      screenSharing: p.screenSharing,
      handRaised: p.handRaised,
    });
  }

  const selfPeer = {
    ws,
    name,
    micMuted,
    camOff,
    screenSharing: false,
    handRaised: false,
  };
  room.set(peerId, selfPeer);

  sendSafe(ws, {
    type: "welcome",
    peerId,
    roomId,
    peers: existingPeers,
  });

  // Notify everyone else that peer joined
  for (const [id, p] of room.entries()) {
    if (id !== peerId) {
      sendSafe(p.ws, {
        type: "peer-joined",
        peer: {
          peerId,
          name: selfPeer.name,
          micMuted: selfPeer.micMuted,
          camOff: selfPeer.camOff,
          screenSharing: false,
          handRaised: false,
        },
      });
    }
  }

  ws.on("message", (raw) => {
    const r = rooms.get(roomId);
    if (!r) return;
    let msg;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf-8"));
    } catch {
      return;
    }

    switch (msg.type) {
      case "offer":
      case "answer":
      case "ice": {
        const target = typeof msg.to === "string" ? r.get(msg.to) : null;
        if (target) {
          sendSafe(target.ws, { ...msg, from: peerId });
        }
        break;
      }
      case "state": {
        const me = r.get(peerId);
        if (!me) return;
        if (typeof msg.micMuted === "boolean") me.micMuted = msg.micMuted;
        if (typeof msg.camOff === "boolean") me.camOff = msg.camOff;
        if (typeof msg.screenSharing === "boolean") me.screenSharing = msg.screenSharing;
        if (typeof msg.handRaised === "boolean") me.handRaised = msg.handRaised;
        for (const [id, p] of r.entries()) {
          if (id !== peerId) {
            sendSafe(p.ws, {
              type: "peer-state",
              peerId,
              micMuted: me.micMuted,
              camOff: me.camOff,
              screenSharing: me.screenSharing,
              handRaised: me.handRaised,
            });
          }
        }
        break;
      }
      case "chat": {
        const text = typeof msg.text === "string" ? msg.text.trim().slice(0, 800) : "";
        if (!text) return;
        const me = r.get(peerId);
        const packet = {
          type: "chat",
          id: randomId(5),
          from: peerId,
          name: me?.name || "Guest",
          text,
          ts: Date.now(),
        };
        for (const p of r.values()) {
          sendSafe(p.ws, packet);
        }
        break;
      }
    }
  });

  ws.on("close", () => {
    const r = rooms.get(roomId);
    if (!r) return;
    r.delete(peerId);
    if (r.size === 0) {
      rooms.delete(roomId);
    } else {
      for (const p of r.values()) {
        sendSafe(p.ws, { type: "peer-left", peerId });
      }
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[rigby-meet-ws] listening on :${PORT}`);
});
