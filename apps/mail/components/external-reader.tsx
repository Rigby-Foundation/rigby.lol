"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  Lock,
  Paperclip,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  base64ToBytes,
  decryptMailWithPassword,
  encryptMailForPublicKey,
  importPublicKeySpki,
  type DecryptedMailPayload,
} from "@/lib/crypto";

interface ExternalMeta {
  token: string;
  senderAddress: string;
  senderName: string;
  senderPublicKey: string;
  recipientEmail: string;
  passwordHint: string;
  salt: string;
  iv: string;
  ct: string;
  createdAt: number;
  expiresAt: number;
}

export function ExternalReader({ token }: { token: string }) {
  const [meta, setMeta] = React.useState<ExternalMeta | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [decrypting, setDecrypting] = React.useState(false);
  const [decrypted, setDecrypted] = React.useState<DecryptedMailPayload | null>(null);

  const [replyText, setReplyText] = React.useState("");
  const [sendingReply, setSendingReply] = React.useState(false);
  const [replySent, setReplySent] = React.useState(false);

  React.useEffect(() => {
    fetch(`/api/external/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Message not found or expired.");
        setMeta(j);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load message"))
      .finally(() => setLoading(false));
  }, [token]);

  const handleDecrypt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta || !password) return;
    setDecrypting(true);
    setError("");
    try {
      const plain = await decryptMailWithPassword(password, {
        salt: meta.salt,
        iv: meta.iv,
        ct: meta.ct,
      });
      setDecrypted(plain);
    } catch {
      setError("Wrong password — decryption failed.");
    } finally {
      setDecrypting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta || !decrypted || !replyText.trim()) return;
    setSendingReply(true);
    setError("");
    try {
      const pubKey = await importPublicKeySpki(meta.senderPublicKey);
      const subj = decrypted.subject.toLowerCase().startsWith("re:")
        ? decrypted.subject
        : `Re: ${decrypted.subject}`;
      const envelope = await encryptMailForPublicKey(pubKey, {
        subject: subj,
        text: replyText.trim(),
      });
      const res = await fetch(`/api/external/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ envelope }),
      });
      if (!res.ok) throw new Error("Failed to deliver encrypted reply.");
      setReplySent(true);
      setReplyText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reply failed");
    } finally {
      setSendingReply(false);
    }
  };

  const downloadAttachment = (att: { name: string; type: string; dataB64: string }) => {
    const bytes = base64ToBytes(att.dataB64);
    const blob = new Blob([bytes], { type: att.type || "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = att.name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-white/[0.08] h-14 px-4 sm:px-6 flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <RigbyLogo className="h-5 w-auto" />
          <span className="text-zinc-600">/</span>
          <span className="text-sm font-semibold text-white">Mail</span>
        </Link>
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>End-to-End Encrypted</span>
        </span>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-12">
        {loading ? (
          <p className="text-sm text-zinc-500 font-mono text-center py-12">Loading encrypted envelope...</p>
        ) : !meta ? (
          <Card>
            <CardContent className="p-8 text-center space-y-2">
              <Lock className="h-6 w-6 text-zinc-500 mx-auto" />
              <h1 className="text-lg font-semibold text-white">Message unavailable</h1>
              <p className="text-xs text-zinc-400">{error || "This encrypted message does not exist or has expired."}</p>
            </CardContent>
          </Card>
        ) : !decrypted ? (
          <Card>
            <CardContent className="p-6 sm:p-8 space-y-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#FF5A1F]">
                  <Lock className="h-3 w-3" />
                  <span>CONFIDENTIAL ENCRYPTED EMAIL</span>
                </div>
                <h1 className="text-xl font-semibold text-white">
                  From {meta.senderName || meta.senderAddress}
                </h1>
                <p className="text-xs text-zinc-400 font-mono">
                  {meta.senderAddress} → {meta.recipientEmail}
                </p>
              </div>

              {meta.passwordHint && (
                <div className="rounded-lg border border-white/[0.08] bg-[#09090b] px-3 py-2 text-xs text-zinc-300">
                  <span className="text-zinc-500">Password hint:</span> {meta.passwordHint}
                </div>
              )}

              <form onSubmit={handleDecrypt} className="space-y-3">
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter shared decryption password..."
                  autoFocus
                  required
                  className="bg-[#09090b] border-white/15"
                />
                {error && <p className="text-xs text-red-400">{error}</p>}
                <Button type="submit" variant="brand" disabled={decrypting} className="w-full">
                  <Lock className="h-4 w-4" />
                  <span>{decrypting ? "Decrypting locally..." : "Decrypt Message"}</span>
                </Button>
              </form>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Decryption runs 100% locally in your browser using AES-256-GCM. Your password is never sent to Rigby Mail.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            <Card>
              <CardContent className="p-6 space-y-4">
                <div className="border-b border-white/[0.08] pb-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400">
                      <Lock className="h-3 w-3" />
                      Decrypted locally
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {new Date(meta.createdAt * 1000).toLocaleString()}
                    </span>
                  </div>
                  <h1 className="text-xl font-semibold text-white">{decrypted.subject}</h1>
                  <p className="text-xs font-mono text-zinc-400">
                    From: {meta.senderName} &lt;{meta.senderAddress}&gt;
                  </p>
                </div>

                <div className="whitespace-pre-wrap text-sm text-zinc-200 leading-relaxed">
                  {decrypted.text}
                </div>

                {decrypted.attachments && decrypted.attachments.length > 0 && (
                  <div className="pt-4 border-t border-white/[0.08] space-y-2">
                    <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5" />
                      <span>Attachments ({decrypted.attachments.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {decrypted.attachments.map((att, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => downloadAttachment(att)}
                          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#09090b] hover:border-white/25 px-3 py-1.5 text-xs text-zinc-200 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-[#FF5A1F]" />
                          <span>{att.name}</span>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {(att.size / 1024).toFixed(1)} KB
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Encrypted E2E Reply Box */}
            <Card>
              <CardContent className="p-6 space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Send End-to-End Encrypted Reply to {meta.senderAddress}</span>
                </h2>
                {replySent ? (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Your reply was encrypted directly to {meta.senderAddress}&apos;s RSA-4096 public key and delivered to their Inbox.</span>
                  </div>
                ) : (
                  <form onSubmit={handleReply} className="space-y-3">
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      rows={4}
                      required
                      placeholder="Write your encrypted reply..."
                      className="w-full rounded-lg border border-white/15 bg-[#09090b] p-3 text-sm text-zinc-100 outline-none focus:border-white/30"
                    />
                    {error && <p className="text-xs text-red-400">{error}</p>}
                    <Button type="submit" variant="brand" disabled={sendingReply}>
                      <Send className="h-3.5 w-3.5" />
                      <span>{sendingReply ? "Encrypting & sending..." : "Send Encrypted Reply"}</span>
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
