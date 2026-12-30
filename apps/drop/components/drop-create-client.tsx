"use client";

import * as React from "react";
import { Check, Copy, FileUp, Lock, Radio, Shield, Trash2, Upload } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rigby/ui/components/select";
import { Textarea } from "@rigby/ui/components/textarea";
import {
  CHUNK_SIZE,
  ICE_CONFIG,
  MAX_TEMP_BYTES,
  b64urlEncode,
  encryptDrop,
  formatBytes,
  importRawAesKey,
  randomRoomId,
  uploadDropWithProgress,
} from "@/lib/crypto";
import { type DropLang, DropShell, useDropLang } from "./drop-shell";

const DICT: Record<DropLang, Record<string, string>> = {
  en: {
    title: "Encrypted drops & instant P2P transfers.",
    subtitle:
      "Everything is encrypted in your browser with AES-256-GCM. Decryption keys stay in the URL fragment and never reach our servers.",
    tab_text: "Secret Text",
    tab_file: "Temporary File",
    tab_p2p: "P2P Direct",
    label_secret: "Content (encrypted before upload)",
    ph_secret: "Paste code, credentials, notes, or secrets...",
    label_ttl: "Expires in",
    label_views: "Max views",
    label_downloads: "Max downloads",
    label_pass: "Optional passphrase",
    ph_pass: "Leave blank for key-in-URL",
    btn_create_text: "Encrypt & Create Link",
    dz_file_title: "Drop a file here or click to browse",
    dz_file_sub: "Encrypted in browser before upload · up to 100 MB · auto-deleted on expiry",
    btn_create_file: "Encrypt & Upload",
    dz_p2p_title: "Select any file to stream peer-to-peer",
    dz_p2p_sub:
      "Zero upload wait · no file size limit · direct WebRTC + AES-256-GCM · keep this tab open while transferring",
    btn_start_p2p: "Create Instant P2P Link",
    btn_stop_p2p: "Stop sharing",
    btn_copy: "Copy",
    copied: "Copied",
    btn_new: "Create another drop",
    link_ready: "Encrypted link ready",
    key_note:
      "The decryption key is inside the #fragment of this URL. If you lose the link, the data cannot be recovered.",
    g1_title: "Zero-knowledge encryption",
    g1_desc:
      "Files and text are encrypted locally with AES-256-GCM before upload. The server only stores random ciphertext.",
    g2_title: "No upload wait with P2P",
    g2_desc:
      "Stream large files directly from your browser to the recipient over WebRTC without touching server storage.",
    g3_title: "Automatic destruction",
    g3_desc:
      "Burn-after-reading drops delete on first decrypt, and expired blobs are automatically shredded from disk.",
  },
  ru: {
    title: "Шифрованный обмен и мгновенный P2P.",
    subtitle:
      "Всё шифруется в браузере с помощью AES-256-GCM. Ключ расшифровки остаётся в #фрагменте ссылки и никогда не отправляется на сервер.",
    tab_text: "Секретный текст",
    tab_file: "Временный файл",
    tab_p2p: "P2P напрямую",
    label_secret: "Содержимое (шифруется до отправки)",
    ph_secret: "Вставьте текст, код, пароли или заметки...",
    label_ttl: "Срок жизни",
    label_views: "Лимит просмотров",
    label_downloads: "Лимит скачиваний",
    label_pass: "Пароль (необязательно)",
    ph_pass: "Оставьте пустым для ключа в ссылке",
    btn_create_text: "Зашифровать и создать ссылку",
    dz_file_title: "Перетащите файл сюда или нажмите для выбора",
    dz_file_sub: "Шифруется в браузере · до 100 МБ · автоудаление по таймеру",
    btn_create_file: "Зашифровать и загрузить",
    dz_p2p_title: "Выберите любой файл для передачи P2P",
    dz_p2p_sub:
      "Без ожидания загрузки · без лимита размера · напрямую через WebRTC + AES-256-GCM · не закрывайте вкладку во время передачи",
    btn_start_p2p: "Создать P2P-ссылку",
    btn_stop_p2p: "Остановить раздачу",
    btn_copy: "Копировать",
    copied: "Скопировано",
    btn_new: "Создать ещё",
    link_ready: "Шифрованная ссылка готова",
    key_note:
      "Ключ расшифровки находится в #фрагменте ссылки. Без полной ссылки восстановить данные невозможно.",
    g1_title: "Нулевое разглашение",
    g1_desc:
      "Текст и файлы шифруются локально (AES-256-GCM) до отправки. Сервер хранит только случайный шифротекст.",
    g2_title: "Мгновенный P2P без ожидания",
    g2_desc:
      "Передавайте большие файлы напрямую из браузера получателю через WebRTC, минуя хранилище сервера.",
    g3_title: "Автоудаление",
    g3_desc:
      "Одноразовые ссылки удаляются сразу после открытия, а просроченные файлы стираются с диска автоматически.",
  },
};

type Mode = "text" | "file" | "p2p";

interface PeerState {
  peerId: string;
  status: string;
  progress: number;
}

const TTL_OPTIONS = [
  { value: "600", label: "10 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "21600", label: "6 hours" },
  { value: "86400", label: "24 hours" },
  { value: "604800", label: "7 days" },
];

const TEXT_VIEW_OPTIONS = [
  { value: "1", label: "1 (Burn after reading)" },
  { value: "5", label: "5 views" },
  { value: "20", label: "20 views" },
  { value: "0", label: "Unlimited until expiry" },
];

const FILE_VIEW_OPTIONS = [
  { value: "1", label: "1 (Burn after download)" },
  { value: "5", label: "5 downloads" },
  { value: "20", label: "20 downloads" },
  { value: "0", label: "Unlimited until expiry" },
];

export function DropCreateClient() {
  const [lang, toggleLang] = useDropLang();
  const t = DICT[lang];
  const [mode, setMode] = React.useState<Mode>("text");

  // Result state (text & file)
  const [resultUrl, setResultUrl] = React.useState("");
  const [resultMeta, setResultMeta] = React.useState("");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  // Text form state
  const [textContent, setTextContent] = React.useState("");
  const [textTtl, setTextTtl] = React.useState("3600");
  const [textViews, setTextViews] = React.useState("1");
  const [textPass, setTextPass] = React.useState("");
  const [textStatus, setTextStatus] = React.useState("AES-256-GCM");
  const [textBusy, setTextBusy] = React.useState(false);

  // File form state
  const [tempFile, setTempFile] = React.useState<File | null>(null);
  const [fileTtl, setFileTtl] = React.useState("3600");
  const [fileViews, setFileViews] = React.useState("5");
  const [filePass, setFilePass] = React.useState("");
  const [fileStatus, setFileStatus] = React.useState("");
  const [fileProgress, setFileProgress] = React.useState<number | null>(null);
  const [fileProgressText, setFileProgressText] = React.useState("");
  const [fileBusy, setFileBusy] = React.useState(false);
  const [fileDragOver, setFileDragOver] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // P2P sender state
  const [p2pFile, setP2PFile] = React.useState<File | null>(null);
  const [p2pDragOver, setP2PDragOver] = React.useState(false);
  const [p2pShareUrl, setP2PShareUrl] = React.useState("");
  const [p2pSharing, setP2PSharing] = React.useState(false);
  const [p2pStatus, setP2PStatus] = React.useState("");
  const [peers, setPeers] = React.useState<PeerState[]>([]);
  const p2pInputRef = React.useRef<HTMLInputElement>(null);

  const senderWsRef = React.useRef<WebSocket | null>(null);
  const senderAesKeyRef = React.useRef<CryptoKey | null>(null);
  const p2pFileRef = React.useRef<File | null>(null);
  const senderPeersRef = React.useRef<
    Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel }>
  >(new Map());

  const copyValue = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1200);
    } catch {
      // ignore
    }
  };

  const cleanupSender = React.useCallback(() => {
    for (const p of senderPeersRef.current.values()) {
      try {
        p.dc.close();
      } catch {
        // ignore
      }
      try {
        p.pc.close();
      } catch {
        // ignore
      }
    }
    senderPeersRef.current.clear();
    setPeers([]);
    try {
      senderWsRef.current?.close();
    } catch {
      // ignore
    }
    senderWsRef.current = null;
    setP2PSharing(false);
    setP2PShareUrl("");
    setP2PStatus("");
  }, []);

  React.useEffect(() => {
    return () => cleanupSender();
  }, [cleanupSender]);

  const handleCreateText = async () => {
    if (!textContent.trim()) {
      setTextStatus(lang === "ru" ? "Введите текст" : "Enter some text first");
      return;
    }
    setTextBusy(true);
    setResultUrl("");
    setTextStatus(lang === "ru" ? "Шифрование..." : "Encrypting locally...");
    try {
      const payload = new TextEncoder().encode(textContent);
      const { cipherBytes, header, keyFragment } = await encryptDrop(
        { kind: "text" },
        payload,
        textPass
      );
      setTextStatus(lang === "ru" ? "Отправка..." : "Uploading ciphertext...");
      const maxViews = Number(textViews);
      const res = await uploadDropWithProgress(cipherBytes, {
        kind: "text",
        header,
        ttlSeconds: Number(textTtl),
        maxViews,
      });
      setResultUrl(`${window.location.origin}/d/${res.id}#${keyFragment}`);
      setResultMeta(
        `${formatBytes(res.sizeBytes)} · ${
          maxViews === 1
            ? "burn after reading"
            : maxViews > 0
            ? `${maxViews} views`
            : "unlimited"
        }`
      );
      setTextStatus("AES-256-GCM · encrypted");
    } catch (err) {
      setTextStatus(err instanceof Error ? err.message : "Error");
    } finally {
      setTextBusy(false);
    }
  };

  const pickTempFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_TEMP_BYTES) {
      setTempFile(null);
      setFileStatus(`Too large (${formatBytes(f.size)} > 100 MB). Switch to P2P Direct.`);
      return;
    }
    setTempFile(f);
    setFileStatus("Ready to encrypt in browser");
    setFileProgress(null);
  };

  const handleCreateFile = async () => {
    if (!tempFile) return;
    setFileBusy(true);
    setResultUrl("");
    setFileProgress(10);
    setFileProgressText("Encrypting in browser...");
    try {
      const rawBytes = new Uint8Array(await tempFile.arrayBuffer());
      const { cipherBytes, header, keyFragment } = await encryptDrop(
        {
          kind: "file",
          name: tempFile.name,
          mime: tempFile.type || "application/octet-stream",
          size: tempFile.size,
        },
        rawBytes,
        filePass
      );
      const res = await uploadDropWithProgress(
        cipherBytes,
        {
          kind: "file",
          header,
          ttlSeconds: Number(fileTtl),
          maxViews: Number(fileViews),
        },
        (pct) => {
          const p = Math.round(15 + pct * 85);
          setFileProgress(p);
          setFileProgressText(`Uploading ciphertext: ${p}%`);
        }
      );
      setResultUrl(`${window.location.origin}/d/${res.id}#${keyFragment}`);
      setResultMeta(`${tempFile.name} · ${formatBytes(tempFile.size)}`);
      setFileProgress(100);
      setFileProgressText("Done (100%)");
      setFileStatus("Encrypted & stored temporarily");
    } catch (err) {
      setFileStatus(err instanceof Error ? err.message : "Error");
    } finally {
      setFileBusy(false);
    }
  };

  const updatePeer = (peerId: string, patch: Partial<PeerState>) => {
    setPeers((prev) => {
      const exists = prev.some((p) => p.peerId === peerId);
      if (!exists) {
        return [...prev, { peerId, status: patch.status || "", progress: patch.progress || 0 }];
      }
      return prev.map((p) => (p.peerId === peerId ? { ...p, ...patch } : p));
    });
  };

  const streamFileToChannel = async (
    file: File,
    dc: RTCDataChannel,
    aesKey: CryptoKey,
    onProgress: (sent: number, total: number, speed: number) => void
  ) => {
    let offset = 0;
    let seq = 0;
    const startTime = performance.now();
    let lastReport = 0;

    while (offset < file.size) {
      if (dc.readyState !== "open") return;
      if (dc.bufferedAmount > 2 * 1024 * 1024) {
        await new Promise<void>((resolve) => {
          dc.onbufferedamountlow = () => {
            dc.onbufferedamountlow = null;
            resolve();
          };
        });
      }

      const slice = file.slice(offset, offset + CHUNK_SIZE);
      const plain = await slice.arrayBuffer();
      const iv = new Uint8Array(new ArrayBuffer(12));
      new DataView(iv.buffer).setUint32(8, seq, false);
      crypto.getRandomValues(iv.subarray(0, 8));

      const enc = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, plain));
      const frame = new Uint8Array(12 + enc.byteLength);
      frame.set(iv, 0);
      frame.set(enc, 12);
      dc.send(frame.buffer);

      offset += plain.byteLength;
      seq++;
      const now = performance.now();
      if (now - lastReport > 120 || offset >= file.size) {
        lastReport = now;
        const elapsed = Math.max(0.05, (now - startTime) / 1000);
        onProgress(offset, file.size, offset / elapsed);
      }
    }

    dc.send(JSON.stringify({ type: "eof" }));
  };

  const setupPeerForReceiver = async (peerId: string) => {
    const file = p2pFileRef.current;
    const aesKey = senderAesKeyRef.current;
    const ws = senderWsRef.current;
    if (!file || !aesKey || !ws) return;

    const pc = new RTCPeerConnection(ICE_CONFIG);
    const dc = pc.createDataChannel("rigby-p2p", { ordered: true });
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = 512 * 1024;

    senderPeersRef.current.set(peerId, { pc, dc });
    updatePeer(peerId, { status: "Negotiating WebRTC...", progress: 0 });
    setP2PStatus(`Active peers: ${senderPeersRef.current.size}`);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ice", to: peerId, candidate: ev.candidate }));
      }
    };

    dc.onopen = async () => {
      updatePeer(peerId, { status: "Connected. Waiting for download start." });
      const iv = new Uint8Array(new ArrayBuffer(12));
      crypto.getRandomValues(iv);
      const metaBytes = new TextEncoder().encode(
        JSON.stringify({
          name: file.name,
          size: file.size,
          mime: file.type || "application/octet-stream",
        })
      );
      const encMeta = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, metaBytes);
      dc.send(
        JSON.stringify({
          type: "meta",
          iv: b64urlEncode(iv),
          data: b64urlEncode(new Uint8Array(encMeta)),
        })
      );
    };

    dc.onmessage = async (ev) => {
      if (typeof ev.data !== "string") return;
      const m = JSON.parse(ev.data);
      if (m.type === "start") {
        await streamFileToChannel(file, dc, aesKey, (sent, total, speed) => {
          const pct = Math.min(100, Math.round((sent / Math.max(1, total)) * 100));
          updatePeer(peerId, {
            progress: pct,
            status: `${pct}% · ${formatBytes(speed)}/s`,
          });
        });
        updatePeer(peerId, { progress: 100, status: "Completed (100%)" });
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    ws.send(JSON.stringify({ type: "offer", to: peerId, sdp: offer }));
  };

  const handleStartP2P = async () => {
    if (!p2pFile) return;
    p2pFileRef.current = p2pFile;
    const roomId = randomRoomId();
    const rawKey = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(rawKey);
    senderAesKeyRef.current = await importRawAesKey(rawKey);

    setP2PShareUrl(`${window.location.origin}/p/${roomId}#${b64urlEncode(rawKey)}`);
    setP2PSharing(true);
    setP2PStatus("Waiting for recipient to open the link...");

    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/p2p?room=${roomId}&role=sender`);
    senderWsRef.current = ws;

    ws.onmessage = async (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "receiver-joined") {
        await setupPeerForReceiver(msg.peerId);
      } else if (msg.type === "answer" && msg.from) {
        const peer = senderPeersRef.current.get(msg.from);
        if (peer) await peer.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === "ice" && msg.from && msg.candidate) {
        const peer = senderPeersRef.current.get(msg.from);
        if (peer) await peer.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else if (msg.type === "receiver-left" && msg.from) {
        const peer = senderPeersRef.current.get(msg.from);
        if (peer) {
          try {
            peer.pc.close();
          } catch {
            // ignore
          }
          senderPeersRef.current.delete(msg.from);
          setPeers((prev) => prev.filter((p) => p.peerId !== msg.from));
          setP2PStatus(
            senderPeersRef.current.size
              ? `Active peers: ${senderPeersRef.current.size}`
              : "Waiting for recipient to open the link..."
          );
        }
      }
    };

    ws.onclose = () => {
      setP2PStatus("Signaling disconnected.");
    };
  };

  const resetForm = () => {
    setResultUrl("");
    setResultMeta("");
    setTextContent("");
    setTextPass("");
    setFilePass("");
    setTempFile(null);
    setFileProgress(null);
    setFileStatus("");
  };

  return (
    <DropShell lang={lang} onToggleLang={toggleLang}>
      <div className="mb-8">
        <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
          {t.title}
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm sm:text-base text-zinc-400 leading-relaxed">
          {t.subtitle}
        </p>
      </div>

      {/* Mode Tabs */}
      <div
        role="tablist"
        aria-label="Drop mode"
        className="inline-flex flex-wrap gap-1 rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-1 mb-5"
      >
        {(
          [
            { id: "text", label: t.tab_text, icon: Lock },
            { id: "file", label: t.tab_file, icon: FileUp },
            { id: "p2p", label: t.tab_p2p, icon: Radio },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(tab.id);
                setResultUrl("");
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-white text-[#09090b]"
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <Card>
        <CardContent className="space-y-5">
          {/* Secret Text Panel */}
          {mode === "text" && (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="text-input">{t.label_secret}</Label>
                <Textarea
                  id="text-input"
                  rows={7}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  placeholder={t.ph_secret}
                  className="font-mono text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="text-ttl">{t.label_ttl}</Label>
                  <Select value={textTtl} onValueChange={setTextTtl}>
                    <SelectTrigger id="text-ttl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TTL_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="text-views">{t.label_views}</Label>
                  <Select value={textViews} onValueChange={setTextViews}>
                    <SelectTrigger id="text-views">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TEXT_VIEW_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="text-pass">{t.label_pass}</Label>
                  <Input
                    id="text-pass"
                    type="password"
                    value={textPass}
                    onChange={(e) => setTextPass(e.target.value)}
                    placeholder={t.ph_pass}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="font-mono text-xs text-zinc-500">{textStatus}</span>
                <Button
                  type="button"
                  variant="brand"
                  disabled={textBusy}
                  onClick={handleCreateText}
                >
                  {t.btn_create_text}
                </Button>
              </div>
            </>
          )}

          {/* Temporary File Panel */}
          {mode === "file" && (
            <>
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setFileDragOver(true);
                }}
                onDragLeave={() => setFileDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setFileDragOver(false);
                  pickTempFile(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-xl border border-dashed p-8 text-center transition-colors cursor-pointer ${
                  fileDragOver
                    ? "border-white/50 bg-white/[0.04]"
                    : "border-white/15 bg-[#09090b] hover:border-white/30"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => pickTempFile(e.target.files?.[0])}
                />
                <Upload className="mx-auto h-6 w-6 text-zinc-400 mb-3" />
                <div className="text-sm font-medium text-white">
                  {tempFile
                    ? `${tempFile.name} (${formatBytes(tempFile.size)})`
                    : t.dz_file_title}
                </div>
                <div className="mt-1 text-xs text-zinc-500">{t.dz_file_sub}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="file-ttl">{t.label_ttl}</Label>
                  <Select value={fileTtl} onValueChange={setFileTtl}>
                    <SelectTrigger id="file-ttl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TTL_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="file-views">{t.label_downloads}</Label>
                  <Select value={fileViews} onValueChange={setFileViews}>
                    <SelectTrigger id="file-views">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FILE_VIEW_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="file-pass">{t.label_pass}</Label>
                  <Input
                    id="file-pass"
                    type="password"
                    value={filePass}
                    onChange={(e) => setFilePass(e.target.value)}
                    placeholder={t.ph_pass}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              {fileProgress !== null && (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-[#FF5A1F] transition-all"
                      style={{ width: `${fileProgress}%` }}
                    />
                  </div>
                  <div className="font-mono text-xs text-zinc-400">{fileProgressText}</div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="font-mono text-xs text-zinc-500">{fileStatus}</span>
                <Button
                  type="button"
                  variant="brand"
                  disabled={!tempFile || fileBusy}
                  onClick={handleCreateFile}
                >
                  {t.btn_create_file}
                </Button>
              </div>
            </>
          )}

          {/* P2P Direct Panel */}
          {mode === "p2p" && (
            <>
              {!p2pSharing ? (
                <>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => p2pInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        p2pInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setP2PDragOver(true);
                    }}
                    onDragLeave={() => setP2PDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setP2PDragOver(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) setP2PFile(f);
                    }}
                    className={`rounded-xl border border-dashed p-8 text-center transition-colors cursor-pointer ${
                      p2pDragOver
                        ? "border-white/50 bg-white/[0.04]"
                        : "border-white/15 bg-[#09090b] hover:border-white/30"
                    }`}
                  >
                    <input
                      ref={p2pInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setP2PFile(f);
                      }}
                    />
                    <Radio className="mx-auto h-6 w-6 text-zinc-400 mb-3" />
                    <div className="text-sm font-medium text-white">
                      {p2pFile
                        ? `${p2pFile.name} (${formatBytes(p2pFile.size)})`
                        : t.dz_p2p_title}
                    </div>
                    <div className="mt-1 text-xs text-zinc-500">{t.dz_p2p_sub}</div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="font-mono text-xs text-zinc-500">
                      WebRTC DataChannel · E2EE
                    </span>
                    <Button
                      type="button"
                      variant="brand"
                      disabled={!p2pFile}
                      onClick={handleStartP2P}
                    >
                      {t.btn_start_p2p}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm font-medium text-white">
                      {p2pFile?.name}{" "}
                      <span className="font-mono text-xs text-zinc-500">
                        ({formatBytes(p2pFile?.size || 0)})
                      </span>
                    </div>
                    <Button type="button" variant="destructive" size="sm" onClick={cleanupSender}>
                      {t.btn_stop_p2p}
                    </Button>
                  </div>

                  <div className="flex gap-2">
                    <Input value={p2pShareUrl} readOnly className="font-mono text-xs" />
                    <Button
                      type="button"
                      variant="default"
                      onClick={() => copyValue("p2p", p2pShareUrl)}
                    >
                      {copiedId === "p2p" ? (
                        <>
                          <Check className="h-4 w-4" />
                          <span>{t.copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          <span>{t.btn_copy}</span>
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="font-mono text-xs text-zinc-400">{p2pStatus}</div>

                  {peers.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {peers.map((peer) => (
                        <div
                          key={peer.peerId}
                          className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-xs text-zinc-400">
                            <span>Peer #{peer.peerId.slice(0, 6)}</span>
                            <span>{peer.status}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className="h-full bg-[#FF5A1F] transition-all"
                              style={{ width: `${peer.progress}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Result Banner for Text & Temp File */}
          {resultUrl && (
            <div className="mt-4 rounded-xl border border-white/15 bg-[#09090b] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{t.link_ready}</span>
                <span className="font-mono text-xs text-zinc-500">{resultMeta}</span>
              </div>
              <div className="flex gap-2">
                <Input value={resultUrl} readOnly className="font-mono text-xs" />
                <Button
                  type="button"
                  variant="default"
                  onClick={() => copyValue("result", resultUrl)}
                >
                  {copiedId === "result" ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>{t.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>{t.btn_copy}</span>
                    </>
                  )}
                </Button>
              </div>
              <p className="text-xs text-zinc-500">{t.key_note}</p>
              <div>
                <Button type="button" variant="outline" size="sm" onClick={resetForm}>
                  {t.btn_new}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Feature Guarantees */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
        {[
          { icon: Shield, title: t.g1_title, desc: t.g1_desc },
          { icon: Radio, title: t.g2_title, desc: t.g2_desc },
          { icon: Trash2, title: t.g3_title, desc: t.g3_desc },
        ].map((g) => {
          const Icon = g.icon;
          return (
            <div key={g.title} className="bg-[#0c0c0f] p-5 sm:p-6">
              <Icon className="h-4 w-4 text-zinc-400 mb-3" />
              <h2 className="text-sm font-semibold text-white">{g.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{g.desc}</p>
            </div>
          );
        })}
      </div>
    </DropShell>
  );
}
