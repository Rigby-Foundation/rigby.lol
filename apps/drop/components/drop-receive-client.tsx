"use client";

import * as React from "react";
import { Check, Copy, Download, Lock } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { type DropHeader, decryptDrop, formatBytes } from "@/lib/crypto";
import { DropShell, useDropLang } from "./drop-shell";

interface DropMetaResponse {
  id: string;
  kind: "text" | "file";
  header: DropHeader;
  sizeBytes: number;
  maxViews: number;
  views: number;
  remainingViews: number | null;
  expiresAt: number;
}

export function DropReceiveClient({ id }: { id: string }) {
  const [lang, toggleLang] = useDropLang();
  const [keyFragment, setKeyFragment] = React.useState("");
  const [info, setInfo] = React.useState<DropMetaResponse | null>(null);
  const [fatalError, setFatalError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const [passphrase, setPassphrase] = React.useState("");
  const [gateError, setGateError] = React.useState("");
  const [decrypting, setDecrypting] = React.useState(false);

  const [revealedText, setRevealedText] = React.useState<string | null>(null);
  const [revealedFile, setRevealedFile] = React.useState<{
    name: string;
    mime: string;
    size: number;
    url: string;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    const frag = window.location.hash.replace(/^#/, "").trim();
    setKeyFragment(frag);

    if (!frag) {
      setFatalError("Missing decryption key in URL #fragment.");
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const res = await fetch(`/api/drops/${encodeURIComponent(id)}/meta`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Drop not found or expired.");
        setInfo(data);
      } catch (err) {
        setFatalError(err instanceof Error ? err.message : "Drop not found or expired.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  React.useEffect(() => {
    return () => {
      if (revealedFile?.url) URL.revokeObjectURL(revealedFile.url);
    };
  }, [revealedFile]);

  const handleUnlock = async () => {
    if (!info) return;
    setGateError("");
    if (info.header?.mode === "pass" && !passphrase) {
      setGateError("Passphrase required.");
      return;
    }
    setDecrypting(true);
    try {
      const res = await fetch(`/api/drops/${encodeURIComponent(id)}/blob`, { method: "POST" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Failed to fetch encrypted payload.");
      }
      const cipherBuf = await res.arrayBuffer();
      const { meta, payload } = await decryptDrop(cipherBuf, info.header, keyFragment, passphrase);

      if (meta.kind === "file") {
        const mime = meta.mime || "application/octet-stream";
        const name = meta.name || "download";
        const blob = new Blob([payload], { type: mime });
        const url = URL.createObjectURL(blob);
        setRevealedFile({ name, mime, size: meta.size || payload.byteLength, url });
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
      } else {
        setRevealedText(new TextDecoder().decode(payload));
      }
    } catch (err) {
      if (err instanceof Error && err.name === "OperationError") {
        setGateError("Decryption failed: wrong key or passphrase.");
      } else {
        setGateError(err instanceof Error ? err.message : "Decryption failed.");
      }
    } finally {
      setDecrypting(false);
    }
  };

  const copyText = async () => {
    if (!revealedText) return;
    try {
      await navigator.clipboard.writeText(revealedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore
    }
  };

  return (
    <DropShell lang={lang} onToggleLang={toggleLang}>
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          {lang === "ru" ? "Зашифрованный дроп" : "Encrypted drop"}
        </h1>
        {info && (
          <p className="mt-1.5 font-mono text-xs text-zinc-500">
            {info.kind.toUpperCase()} · {formatBytes(info.sizeBytes)} · expires{" "}
            {new Date(info.expiresAt * 1000).toLocaleString()}
          </p>
        )}
      </div>

      <Card>
        <CardContent className="space-y-5">
          {loading ? (
            <div className="font-mono text-sm text-zinc-400">Loading metadata...</div>
          ) : fatalError ? (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-white">
                {lang === "ru" ? "Дроп недоступен" : "Drop unavailable"}
              </h2>
              <p className="text-sm text-zinc-400">{fatalError}</p>
              <Button asChild variant="outline">
                <a href="/">{lang === "ru" ? "Создать новый дроп" : "Create a new drop"}</a>
              </Button>
            </div>
          ) : revealedText !== null ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-zinc-300">Decrypted text</span>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="default" size="sm" onClick={copyText}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? (lang === "ru" ? "Скопировано" : "Copied") : lang === "ru" ? "Копировать" : "Copy"}</span>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href="/">{lang === "ru" ? "Создать новый дроп" : "New drop"}</a>
                  </Button>
                </div>
              </div>
              <pre className="rounded-lg border border-white/[0.08] bg-[#09090b] p-4 font-mono text-xs sm:text-sm text-zinc-100 whitespace-pre-wrap break-words overflow-x-auto">
                {revealedText}
              </pre>
            </div>
          ) : revealedFile ? (
            <div className="space-y-4">
              <div className="text-base font-semibold text-white">{revealedFile.name}</div>
              <p className="text-sm text-zinc-400">
                Decrypted locally ({revealedFile.mime}, {formatBytes(revealedFile.size)}). Click
                Download if it did not start automatically.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="brand">
                  <a href={revealedFile.url} download={revealedFile.name}>
                    <Download className="h-4 w-4" />
                    <span>Download ({formatBytes(revealedFile.size)})</span>
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href="/">{lang === "ru" ? "Создать новый дроп" : "New drop"}</a>
                </Button>
              </div>
            </div>
          ) : info ? (
            <div className="space-y-4">
              <p className="text-sm text-zinc-300">
                {info.maxViews === 1
                  ? "This drop is set to burn after reading. Clicking Decrypt will permanently delete it from the server."
                  : info.remainingViews !== null
                  ? `Remaining downloads/views: ${info.remainingViews}`
                  : "Ready to decrypt locally in your browser."}
              </p>

              {info.header?.mode === "pass" && (
                <div className="flex flex-col gap-2 max-w-sm">
                  <Label htmlFor="drop-pass">
                    {lang === "ru" ? "Введите пароль для расшифровки" : "Enter passphrase to decrypt"}
                  </Label>
                  <Input
                    id="drop-pass"
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleUnlock();
                    }}
                  />
                </div>
              )}

              {gateError && <p className="text-sm text-red-400">{gateError}</p>}

              <Button type="button" variant="brand" disabled={decrypting} onClick={handleUnlock}>
                <Lock className="h-4 w-4" />
                <span>
                  {decrypting
                    ? "Decrypting..."
                    : lang === "ru"
                    ? "Расшифровать и открыть"
                    : "Decrypt & Open"}
                </span>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </DropShell>
  );
}
