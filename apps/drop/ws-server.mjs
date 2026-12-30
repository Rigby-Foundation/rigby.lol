import crypto from "node:crypto";
import http from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.WS_PORT || 8092);
const rooms = new Map();

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("base64url");
}

setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (!room.sender && room.receivers.size === 0 && now - room.createdAt > 120_000) {
      rooms.delete(id);
    }
  }
}, 60_000);

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws/p2p") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }
  const roomId = (url.searchParams.get("room") || "").trim();
  const role = url.searchParams.get("role") === "sender" ? "sender" : "receiver";
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(roomId)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }
  const peerId = randomId(6);
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.rigbyData = { roomId, role, peerId };
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const { roomId, role, peerId } = ws.rigbyData;
  let room = rooms.get(roomId);
  if (!room) {
    room = { id: roomId, sender: null, receivers: new Map(), createdAt: Date.now() };
    rooms.set(roomId, room);
  }

  if (role === "sender") {
    room.sender = ws;
    ws.send(JSON.stringify({ type: "ready", role: "sender", peerId, receivers: room.receivers.size }));
    for (const [rid, rws] of room.receivers.entries()) {
      try {
        rws.send(JSON.stringify({ type: "sender-online" }));
        ws.send(JSON.stringify({ type: "receiver-joined", peerId: rid }));
      } catch {
        // ignore
      }
    }
  } else {
    room.receivers.set(peerId, ws);
    ws.send(
      JSON.stringify({
        type: "ready",
        role: "receiver",
        peerId,
        senderOnline: Boolean(room.sender),
      })
    );
    if (room.sender) {
      try {
        room.sender.send(JSON.stringify({ type: "receiver-joined", peerId }));
      } catch {
        // ignore
      }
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

    if (role === "sender") {
      const target = typeof msg.to === "string" ? r.receivers.get(msg.to) : undefined;
      if (target && target.readyState === 1) {
        target.send(JSON.stringify({ ...msg, from: peerId }));
      }
    } else if (r.sender && r.sender.readyState === 1) {
      r.sender.send(JSON.stringify({ ...msg, from: peerId }));
    }
  });

  ws.on("close", () => {
    const r = rooms.get(roomId);
    if (!r) return;
    if (role === "sender") {
      if (r.sender === ws) r.sender = null;
      for (const rws of r.receivers.values()) {
        try {
          rws.send(JSON.stringify({ type: "sender-offline" }));
        } catch {
          // ignore
        }
      }
    } else {
      r.receivers.delete(peerId);
      if (r.sender) {
        try {
          r.sender.send(JSON.stringify({ type: "receiver-left", peerId }));
        } catch {
          // ignore
        }
      }
    }
    if (!r.sender && r.receivers.size === 0) {
      rooms.delete(roomId);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Rigby Drop WebRTC signaling server listening on ws://0.0.0.0:${PORT}/ws/p2p`);
});
