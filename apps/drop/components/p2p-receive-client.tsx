"use client";

import * as React from "react";
import { Download, Radio } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { ICE_CONFIG, b64urlDecode, formatBytes, importRawAesKey } from "@/lib/crypto";
import { DropShell, useDropLang } from "./drop-shell";

interface FileMeta {
  name: string;
  size: number;
  mime: string;
}

type SaveFilePickerWindow = Window & {
  showSaveFilePicker?: (opts: { suggestedName: string }) => Promise<{
    createWritable: () => Promise<{
      write: (data: BufferSource) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
};

export function P2PReceiveClient({ roomId }: { roomId: string }) {
  const [lang, toggleLang] = useDropLang();
  const [status, setStatus] = React.useState("Connecting to signaling...");
  const [error, setError] = React.useState("");
  const [fileMeta, setFileMeta] = React.useState<FileMeta | null>(null);
  const [downloading, setDownloading] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [stats, setStats] = React.useState("");
  const [speed, setSpeed] = React.useState("");

  const dcRef = React.useRef<RTCDataChannel | null>(null);
  const writableRef = React.useRef<{
    write: (data: BufferSource) => Promise<void>;
    close: () => Promise<void>;
  } | null>(null);
  const chunksRef = React.useRef<ArrayBuffer[]>([]);
  const receivedBytesRef = React.useRef(0);
  const startTimeRef = React.useRef(0);
  const fileMetaRef = React.useRef<FileMeta | null>(null);

  React.useEffect(() => {
    const keyFragment = window.location.hash.replace(/^#/, "").trim();
    if (!keyFragment) {
      setError("Missing decryption key in URL #fragment.");
      setStatus("Error");
      return;
    }

    let ws: WebSocket | null = null;
    let pc: RTCPeerConnection | null = null;
    let pendingDecrypt = Promise.resolve();
    let cancelled = false;

    (async () => {
      let aesKey: CryptoKey;
      try {
        aesKey = await importRawAesKey(b64urlDecode(keyFragment));
      } catch {
        setError("Invalid decryption key.");
        setStatus("Error");
        return;
      }

      if (cancelled) return;
      const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${wsProto}//${window.location.host}/ws/p2p?room=${roomId}&role=receiver`);

      ws.onmessage = async (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "ready") {
          setStatus(
            msg.senderOnline
              ? "Sender online. Establishing direct WebRTC link..."
              : "Waiting for sender (make sure sender tab is still open)..."
          );
        } else if (msg.type === "sender-offline") {
          setStatus("Sender went offline.");
        } else if (msg.type === "offer") {
          pc = new RTCPeerConnection(ICE_CONFIG);
          pc.onicecandidate = (iceEv) => {
            if (iceEv.candidate && ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "ice", candidate: iceEv.candidate }));
            }
          };

          pc.ondatachannel = (dcEv) => {
            const dc = dcEv.channel;
            dc.binaryType = "arraybuffer";
            dcRef.current = dc;
            setStatus("Direct P2P connection established (AES-256-GCM)");

            dc.onmessage = (mEv) => {
              if (typeof mEv.data === "string") {
                const ctrl = JSON.parse(mEv.data);
                if (ctrl.type === "meta") {
                  (async () => {
                    const iv = b64urlDecode(ctrl.iv);
                    const enc = b64urlDecode(ctrl.data);
                    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, enc);
                    const parsed = JSON.parse(new TextDecoder().decode(plain)) as FileMeta;
                    fileMetaRef.current = parsed;
                    setFileMeta(parsed);
                  })().catch(() => {
                    setError("Failed to decrypt metadata (wrong key?).");
                  });
                } else if (ctrl.type === "eof") {
                  pendingDecrypt = pendingDecrypt.then(async () => {
                    setProgress(100);
                    setStats(`Completed (${formatBytes(receivedBytesRef.current)})`);
                    if (writableRef.current) {
                      await writableRef.current.close();
                      writableRef.current = null;
                    } else {
                      const meta = fileMetaRef.current;
                      const blob = new Blob(chunksRef.current, {
                        type: meta?.mime || "application/octet-stream",
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = meta?.name || "download";
                      a.click();
                      chunksRef.current = [];
                    }
                    setStatus("Transfer complete.");
                  });
                }
              } else if (mEv.data instanceof ArrayBuffer) {
                const frame = new Uint8Array(mEv.data);
                pendingDecrypt = pendingDecrypt.then(async () => {
                  const iv = frame.slice(0, 12);
                  const cipher = frame.slice(12);
                  const plainBuf = await crypto.subtle.decrypt(
                    { name: "AES-GCM", iv },
                    aesKey,
                    cipher
                  );
                  if (writableRef.current) {
                    await writableRef.current.write(plainBuf);
                  } else {
                    chunksRef.current.push(plainBuf);
                  }
                  receivedBytesRef.current += plainBuf.byteLength;
                  const meta = fileMetaRef.current;
                  const pct = meta?.size
                    ? Math.min(100, Math.round((receivedBytesRef.current / meta.size) * 100))
                    : 0;
                  setProgress(pct);
                  const elapsed = Math.max(0.05, (performance.now() - startTimeRef.current) / 1000);
                  setStats(
                    `${pct}% (${formatBytes(receivedBytesRef.current)} / ${formatBytes(meta?.size || 0)})`
                  );
                  setSpeed(`${formatBytes(receivedBytesRef.current / elapsed)}/s`);
                });
              }
            };
          };

          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws?.send(JSON.stringify({ type: "answer", sdp: answer }));
        } else if (msg.type === "ice" && pc && msg.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      };
    })();

    return () => {
      cancelled = true;
      try {
        dcRef.current?.close();
      } catch {
        // ignore
      }
      try {
        pc?.close();
      } catch {
        // ignore
      }
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [roomId]);

  const handleStartDownload = async () => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== "open" || !fileMeta) return;
    setDownloading(true);
    chunksRef.current = [];
    receivedBytesRef.current = 0;

    const pickerWin = window as SaveFilePickerWindow;
    if (typeof pickerWin.showSaveFilePicker === "function" && fileMeta.size > 50 * 1024 * 1024) {
      try {
        const handle = await pickerWin.showSaveFilePicker({ suggestedName: fileMeta.name });
        writableRef.current = await handle.createWritable();
      } catch {
        writableRef.current = null;
      }
    }

    startTimeRef.current = performance.now();
    setStats("Starting stream...");
    dc.send(JSON.stringify({ type: "start" }));
  };

  return (
    <DropShell lang={lang} onToggleLang={toggleLang}>
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          {lang === "ru" ? "Прямая P2P-передача" : "Direct P2P Transfer"}
        </h1>
        <p className="mt-1.5 font-mono text-xs text-zinc-500">{status}</p>
      </div>

      <Card>
        <CardContent className="space-y-5">
          {error ? (
            <div className="space-y-4">
              <p className="text-sm text-red-400">{error}</p>
              <Button asChild variant="outline">
                <a href="/">{lang === "ru" ? "Создать новый дроп" : "Create a new drop"}</a>
              </Button>
            </div>
          ) : !fileMeta ? (
            <div className="flex items-center gap-3 text-sm text-zinc-400">
              <Radio className="h-4 w-4 text-zinc-500 animate-pulse" />
              <span>{status}</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="text-base font-semibold text-white">{fileMeta.name}</div>
                <div className="mt-1 font-mono text-xs text-zinc-500">
                  {formatBytes(fileMeta.size)} · Direct P2P · AES-256-GCM
                </div>
              </div>

              {downloading && (
                <div className="space-y-2">
                  <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-[#FF5A1F] transition-all"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-xs text-zinc-400">
                    <span>{stats}</span>
                    <span>{speed}</span>
                  </div>
                </div>
              )}

              <Button
                type="button"
                variant="brand"
                disabled={downloading}
                onClick={handleStartDownload}
              >
                <Download className="h-4 w-4" />
                <span>{lang === "ru" ? "Начать скачивание" : "Start Download"}</span>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </DropShell>
  );
}
