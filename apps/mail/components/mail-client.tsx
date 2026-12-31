"use client";

import * as React from "react";
import {
  Archive,
  AtSign,
  Check,
  Copy,
  Download,
  FileEdit,
  ImageOff,
  Inbox,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Star,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Checkbox } from "@rigby/ui/components/checkbox";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  base64ToBytes,
  bytesToBase64,
  decryptMailEnvelope,
  encryptMailForPublicKey,
  encryptMailWithPassword,
  exportPrivateKeyJwk,
  generateMailboxVault,
  importPrivateKeyJwk,
  importPublicKeySpki,
  unlockPrivateKey,
  type DecryptedMailPayload,
  type MailAttachment,
} from "@/lib/crypto";
import { sanitizeEmailHtml } from "@/lib/sanitize";
import { AliasesPanel } from "./aliases-panel";

interface RigbyUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  role: string;
}

interface MailboxInfo {
  id: string;
  localPart: string;
  address: string;
  displayName: string;
  publicKeySpki: string;
  encryptedPrivateKey: string;
  keySalt: string;
  keyIv: string;
  recoveryEncryptedPrivateKey: string;
  recoverySalt: string;
  recoveryIv: string;
  createdAt: number;
}

interface RawMessage {
  id: string;
  folder: string;
  from: string;
  to: string;
  messageIdHdr: string;
  inReplyTo: string;
  wk: string;
  iv: string;
  ct: string;
  isRead: boolean;
  isStarred: boolean;
  isE2E: boolean;
  hasAttachments: boolean;
  sizeBytes: number;
  createdAt: number;
}

interface DecryptedMessage extends RawMessage {
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
  decryptFailed?: boolean;
}

type FolderId = "inbox" | "starred" | "sent" | "drafts" | "archive" | "trash" | "aliases";

const VAULT_SESSION_KEY = "rigby_mail_vault_jwk_v1";

function formatShortDate(ts: number): string {
  const d = new Date(ts * 1000);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function MailClient() {
  const [loading, setLoading] = React.useState(true);
  const [domain, setDomain] = React.useState("rigby.lol");
  const [rigbyUser, setRigbyUser] = React.useState<RigbyUser | null>(null);
  const [externalEmail, setExternalEmail] = React.useState<string | null>(null);
  const [mailbox, setMailbox] = React.useState<MailboxInfo | null>(null);

  // Unlocked keys in memory
  const [privateKey, setPrivateKey] = React.useState<CryptoKey | null>(null);
  const [publicKey, setPublicKey] = React.useState<CryptoKey | null>(null);

  // Setup state
  const [setupLocal, setSetupLocal] = React.useState("");
  const [setupName, setSetupName] = React.useState("");
  const [setupPass, setSetupPass] = React.useState("");
  const [setupPass2, setSetupPass2] = React.useState("");
  const [setupBusy, setSetupBusy] = React.useState(false);
  const [setupErr, setSetupErr] = React.useState("");
  const [recoveryShown, setRecoveryShown] = React.useState("");
  const [copiedRecovery, setCopiedRecovery] = React.useState(false);

  // Unlock state
  const [unlockPass, setUnlockPass] = React.useState("");
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [unlockBusy, setUnlockBusy] = React.useState(false);
  const [unlockErr, setUnlockErr] = React.useState("");

  // Webmail state
  const [folder, setFolder] = React.useState<FolderId>("inbox");
  const [counts, setCounts] = React.useState<Record<string, { total: number; unread: number }>>({});
  const [messages, setMessages] = React.useState<DecryptedMessage[]>([]);
  const [fetchingMail, setFetchingMail] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [searchQ, setSearchQ] = React.useState("");
  const [allowImagesFor, setAllowImagesFor] = React.useState<Record<string, boolean>>({});
  const [toast, setToast] = React.useState("");

  // Compose modal state
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [compTo, setCompTo] = React.useState("");
  const [compSubject, setCompSubject] = React.useState("");
  const [compBody, setCompBody] = React.useState("");
  const [compReplyTo, setCompReplyTo] = React.useState("");
  const [compAttachments, setCompAttachments] = React.useState<MailAttachment[]>([]);
  const [compExternalE2E, setCompExternalE2E] = React.useState(false);
  const [compExtPassword, setCompExtPassword] = React.useState("");
  const [compExtHint, setCompExtHint] = React.useState("");
  const [compInternalPubKey, setCompInternalPubKey] = React.useState<string | null>(null);
  const [compBusy, setCompBusy] = React.useState(false);
  const [compErr, setCompErr] = React.useState("");

  const showToast = React.useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3500);
  }, []);

  const loadMe = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/me", { cache: "no-store" });
      const d = await res.json();
      setDomain(d.domain || "rigby.lol");
      setRigbyUser(d.rigbyUser || null);
      setExternalEmail(d.email || null);
      setMailbox(d.mailbox || null);

      if (d.rigbyUser && !d.mailbox) {
        setSetupLocal((d.rigbyUser.username || "").toLowerCase().replace(/[^a-z0-9._-]/g, ""));
        setSetupName(d.rigbyUser.name || d.rigbyUser.username || "");
      }

      if (d.mailbox) {
        const pub = await importPublicKeySpki(d.mailbox.publicKeySpki);
        setPublicKey(pub);
        // Restore unlocked session key if still in current tab sessionStorage
        try {
          const cached = sessionStorage.getItem(`${VAULT_SESSION_KEY}_${d.mailbox.id}`);
          if (cached) {
            const pk = await importPrivateKeyJwk(cached);
            setPrivateKey(pk);
          }
        } catch {
          // ignore
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadMe();
  }, [loadMe]);

  // Fetch and decrypt messages for the active folder
  const loadFolder = React.useCallback(
    async (targetFolder: FolderId, silent = false) => {
      if (!privateKey || !mailbox || targetFolder === "aliases") return;
      if (!silent) setFetchingMail(true);
      try {
        const res = await fetch(`/api/messages?folder=${targetFolder}`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        setCounts(d.counts || {});
        const rawList = (d.messages || []) as RawMessage[];
        const decryptedList = await Promise.all(
          rawList.map(async (m): Promise<DecryptedMessage> => {
            try {
              const plain: DecryptedMailPayload = await decryptMailEnvelope(privateKey, {
                wk: m.wk,
                iv: m.iv,
                ct: m.ct,
              });
              return {
                ...m,
                subject: plain.subject || "(No subject)",
                text: plain.text || "",
                html: plain.html,
                attachments: plain.attachments,
              };
            } catch {
              return {
                ...m,
                subject: "[Encrypted — decryption failed]",
                text: "",
                decryptFailed: true,
              };
            }
          })
        );
        setMessages(decryptedList);
      } finally {
        if (!silent) setFetchingMail(false);
      }
    },
    [privateKey, mailbox]
  );

  React.useEffect(() => {
    if (privateKey && mailbox && folder !== "aliases") {
      void loadFolder(folder);
    }
  }, [privateKey, mailbox, folder, loadFolder]);

  // Auto-refresh incoming mail every 20s while unlocked
  React.useEffect(() => {
    if (!privateKey || !mailbox || folder === "aliases") return;
    const t = setInterval(() => {
      void loadFolder(folder, true);
    }, 20_000);
    return () => clearInterval(t);
  }, [privateKey, mailbox, folder, loadFolder]);

  // Auto-detect if compose recipient is an internal @rigby.lol encrypted mailbox
  React.useEffect(() => {
    const addr = compTo.trim().toLowerCase();
    if (!addr.endsWith(`@${domain}`) || !addr.includes("@")) {
      setCompInternalPubKey(null);
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/mailbox/pubkey?address=${encodeURIComponent(addr)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setCompInternalPubKey(d?.publicKeySpki || null);
        })
        .catch(() => setCompInternalPubKey(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [compTo, domain]);

  const handleSetupMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupErr("");
    if (setupPass.length < 8) {
      setSetupErr("Vault password must be at least 8 characters.");
      return;
    }
    if (setupPass !== setupPass2) {
      setSetupErr("Vault passwords do not match.");
      return;
    }
    setSetupBusy(true);
    try {
      const vault = await generateMailboxVault(setupPass);
      const res = await fetch("/api/mailbox/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          localPart: setupLocal,
          displayName: setupName,
          publicKeySpki: vault.publicKeySpkiB64,
          encryptedPrivateKey: vault.encryptedPrivateKey,
          keySalt: vault.keySalt,
          keyIv: vault.keyIv,
          recoveryEncryptedPrivateKey: vault.recoveryEncryptedPrivateKey,
          recoverySalt: vault.recoverySalt,
          recoveryIv: vault.recoveryIv,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed to create mailbox");

      // Store unlocked key for current session
      const jwk = await exportPrivateKeyJwk(vault.privateKey);
      sessionStorage.setItem(`${VAULT_SESSION_KEY}_${d.id}`, jwk);
      setPrivateKey(vault.privateKey);
      setPublicKey(vault.publicKey);
      setRecoveryShown(vault.recoveryCode);
      await loadMe();
    } catch (e) {
      setSetupErr(e instanceof Error ? e.message : "Failed to initialize encrypted vault");
    } finally {
      setSetupBusy(false);
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailbox || !unlockPass) return;
    setUnlockBusy(true);
    setUnlockErr("");
    try {
      const pk = useRecovery
        ? await unlockPrivateKey(
            unlockPass,
            mailbox.recoveryEncryptedPrivateKey,
            mailbox.recoverySalt,
            mailbox.recoveryIv,
            true
          )
        : await unlockPrivateKey(
            unlockPass,
            mailbox.encryptedPrivateKey,
            mailbox.keySalt,
            mailbox.keyIv,
            false
          );
      const jwk = await exportPrivateKeyJwk(pk);
      sessionStorage.setItem(`${VAULT_SESSION_KEY}_${mailbox.id}`, jwk);
      setPrivateKey(pk);
      setUnlockPass("");
    } catch {
      setUnlockErr(useRecovery ? "Invalid recovery code." : "Wrong vault password.");
    } finally {
      setUnlockBusy(false);
    }
  };

  const lockVault = () => {
    if (mailbox) sessionStorage.removeItem(`${VAULT_SESSION_KEY}_${mailbox.id}`);
    setPrivateKey(null);
    setMessages([]);
    setSelectedId(null);
  };

  const logout = async () => {
    lockVault();
    await fetch("/api/auth/logout", { method: "POST" });
    setRigbyUser(null);
    setExternalEmail(null);
    setMailbox(null);
  };

  const selectedMsg = React.useMemo(
    () => messages.find((m) => m.id === selectedId) || null,
    [messages, selectedId]
  );

  const selectMessage = async (m: DecryptedMessage) => {
    setSelectedId(m.id);
    if (!m.isRead) {
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, isRead: true } : x)));
      setCounts((prev) => {
        const cur = prev[m.folder];
        if (!cur) return prev;
        return { ...prev, [m.folder]: { ...cur, unread: Math.max(0, cur.unread - 1) } };
      });
      await fetch(`/api/messages/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: true }),
      });
    }
  };

  const toggleStar = async (m: DecryptedMessage, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const next = !m.isStarred;
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, isStarred: next } : x)));
    await fetch(`/api/messages/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isStarred: next }),
    });
    void loadFolder(folder, true);
  };

  const moveMessage = async (m: DecryptedMessage, dest: "inbox" | "archive" | "trash") => {
    await fetch(`/api/messages/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder: dest }),
    });
    if (selectedId === m.id) setSelectedId(null);
    showToast(dest === "trash" ? "Moved to Trash" : dest === "archive" ? "Archived" : "Moved to Inbox");
    await loadFolder(folder, true);
  };

  const purgeMessage = async (m: DecryptedMessage) => {
    await fetch(`/api/messages/${m.id}`, { method: "DELETE" });
    if (selectedId === m.id) setSelectedId(null);
    showToast("Permanently deleted");
    await loadFolder(folder, true);
  };

  const openCompose = (opts?: { to?: string; subject?: string; body?: string; replyTo?: string }) => {
    setCompTo(opts?.to || "");
    setCompSubject(opts?.subject || "");
    setCompBody(opts?.body || "");
    setCompReplyTo(opts?.replyTo || "");
    setCompAttachments([]);
    setCompExternalE2E(false);
    setCompExtPassword("");
    setCompExtHint("");
    setCompErr("");
    setComposeOpen(true);
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    let total = compAttachments.reduce((s, a) => s + a.size, 0);
    const added: MailAttachment[] = [];
    for (const f of files) {
      if (total + f.size > 8 * 1024 * 1024) {
        setCompErr("Total attachments cannot exceed 8 MB.");
        break;
      }
      const buf = new Uint8Array(await f.arrayBuffer());
      added.push({
        name: f.name,
        type: f.type || "application/octet-stream",
        size: f.size,
        dataB64: bytesToBase64(buf),
      });
      total += f.size;
    }
    setCompAttachments((prev) => [...prev, ...added]);
    e.target.value = "";
  };

  const handleSend = async (asDraft = false) => {
    if (!publicKey || !mailbox) return;
    setCompErr("");
    const to = compTo.trim().toLowerCase();
    if (!asDraft && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
      setCompErr("Enter a valid recipient email address.");
      return;
    }
    if (!asDraft && !compInternalPubKey && compExternalE2E && compExtPassword.length < 4) {
      setCompErr("Set a shared password (min 4 characters) for confidential external email.");
      return;
    }

    setCompBusy(true);
    try {
      const payload: DecryptedMailPayload = {
        subject: compSubject.trim() || "(No subject)",
        text: compBody,
        attachments: compAttachments.length ? compAttachments : undefined,
      };
      const senderEnvelope = await encryptMailForPublicKey(publicKey, payload);

      let reqBody: Record<string, unknown>;
      if (asDraft) {
        reqBody = {
          mode: "draft",
          to,
          inReplyTo: compReplyTo,
          hasAttachments: compAttachments.length > 0,
          senderEnvelope,
        };
      } else if (compInternalPubKey) {
        const rcptPub = await importPublicKeySpki(compInternalPubKey);
        const recipientEnvelope = await encryptMailForPublicKey(rcptPub, payload);
        reqBody = {
          mode: "internal-e2e",
          to,
          inReplyTo: compReplyTo,
          hasAttachments: compAttachments.length > 0,
          senderEnvelope,
          recipientEnvelope,
        };
      } else if (compExternalE2E) {
        const externalBlob = await encryptMailWithPassword(compExtPassword, payload);
        reqBody = {
          mode: "external-e2e",
          to,
          inReplyTo: compReplyTo,
          hasAttachments: compAttachments.length > 0,
          senderEnvelope,
          externalBlob,
          passwordHint: compExtHint,
        };
      } else {
        reqBody = {
          mode: "external-plain",
          to,
          inReplyTo: compReplyTo,
          hasAttachments: compAttachments.length > 0,
          senderEnvelope,
          plain: {
            subject: payload.subject,
            text: payload.text,
            attachments: payload.attachments,
          },
        };
      }

      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Send failed");

      setComposeOpen(false);
      showToast(
        asDraft
          ? "Encrypted draft saved"
          : d.mode === "internal-e2e"
            ? "Sent end-to-end encrypted (RSA-4096)!"
            : d.mode === "external-e2e"
              ? "Sent confidential password-encrypted link!"
              : "Email sent via DKIM-signed SMTP!"
      );
      if (folder === "sent" || folder === "drafts") {
        void loadFolder(folder, true);
      } else {
        void loadFolder(folder, true);
      }
    } catch (e) {
      setCompErr(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setCompBusy(false);
    }
  };

  const downloadAttachment = (att: MailAttachment) => {
    const bytes = base64ToBytes(att.dataB64);
    const blob = new Blob([bytes], { type: att.type || "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = att.name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Filtered messages (client-side search across decrypted plaintext!)
  const filteredMessages = React.useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.subject.toLowerCase().includes(q) ||
        m.from.toLowerCase().includes(q) ||
        m.to.toLowerCase().includes(q) ||
        m.text.toLowerCase().includes(q)
    );
  }, [messages, searchQ]);

  const sanitizedSelected = React.useMemo(() => {
    if (!selectedMsg?.html) return null;
    return sanitizeEmailHtml(selectedMsg.html, Boolean(allowImagesFor[selectedMsg.id]));
  }, [selectedMsg, allowImagesFor]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center font-mono text-xs text-zinc-500">
        Loading Rigby Mail...
      </div>
    );
  }

  // --- 1. UNAUTHENTICATED LANDING ---
  if (!rigbyUser) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b border-white/[0.08] h-14 px-4 sm:px-6 flex items-center justify-between max-w-5xl w-full mx-auto">
          <a href="https://rigby.lol" className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Mail</span>
          </a>
          <Button asChild variant="brand" size="sm">
            <a href="/api/auth/rigby/start">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Sign in with RigbyID</span>
            </a>
          </Button>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-14 space-y-12">
          <section className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#FF5A1F]/30 bg-[#FF5A1F]/10 px-3 py-1 font-mono text-[11px] text-[#FF5A1F]">
              <Lock className="h-3 w-3" />
              <span>Zero-Access RSA-4096 + AES-256-GCM · Full @{domain} Mailboxes</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]">
              End-to-end encrypted email, zero trackers.
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              Claim your own <code className="text-zinc-200">you@{domain}</code> encrypted inbox powered by
              RigbyID. Subjects, bodies, and attachments are encrypted to your 4096-bit keypair before
              touching disk — plus password-encrypted external email and disposable forwarding aliases.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Button asChild variant="brand" size="lg">
                <a href="/api/auth/rigby/start">
                  <Mail className="h-4 w-4" />
                  <span>Open Encrypted Mailbox with RigbyID</span>
                </a>
              </Button>
            </div>
          </section>

          <section className="grid sm:grid-cols-3 gap-4">
            <Card>
              <CardContent className="p-5 space-y-2">
                <Lock className="h-4 w-4 text-[#FF5A1F]" />
                <h2 className="text-sm font-semibold text-white">Zero-Access &amp; E2E</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Internal @{domain} emails encrypt directly in your browser. Incoming external SMTP mail is encrypted on arrival to your public key.
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5 space-y-2">
                <KeyRound className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-semibold text-white">Confidential External Mail</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Send password-protected E2E emails to Gmail/Outlook users — they decrypt &amp; reply securely right in their browser.
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5 space-y-2">
                <ImageOff className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">Spy-Pixel Blocking + Aliases</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Remote images and tracking pixels are blocked by default, alongside disposable @{domain} forwarding aliases.
                </p>
              </CardContent>
            </Card>
          </section>
        </main>
      </div>
    );
  }

  // --- 2. RECOVERY CODE MODAL (shown once right after vault creation) ---
  if (recoveryShown) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="max-w-lg w-full">
          <CardContent className="p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>ENCRYPTED MAILBOX CREATED</span>
              </div>
              <h1 className="text-xl font-semibold text-white">Save your Recovery Code</h1>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Your RSA-4096 private key is encrypted with your Vault Password. Because Rigby Mail is
                zero-knowledge, <strong className="text-zinc-200">we cannot recover your inbox</strong> if
                you forget your Vault Password. Save this code safely offline:
              </p>
            </div>

            <div className="rounded-xl border border-[#FF5A1F]/40 bg-[#09090b] p-4 flex items-center justify-between gap-3">
              <code className="font-mono text-sm sm:text-base text-[#FF5A1F] tracking-wider select-all">
                {recoveryShown}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard?.writeText(recoveryShown);
                  setCopiedRecovery(true);
                }}
              >
                {copiedRecovery ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedRecovery ? "Copied" : "Copy"}</span>
              </Button>
            </div>

            <Button
              type="button"
              variant="brand"
              className="w-full"
              onClick={() => setRecoveryShown("")}
            >
              <span>I saved my Recovery Code — Open Inbox</span>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // --- 3. FIRST-TIME MAILBOX CLAIM & VAULT SETUP ---
  if (!mailbox) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b border-white/[0.08] h-14 px-4 sm:px-6 flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Mail Setup</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={logout}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </Button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <Card className="max-w-md w-full">
            <CardContent className="p-6 sm:p-7 space-y-5">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#FF5A1F]">
                  <Lock className="h-3 w-3" />
                  <span>CLAIM YOUR @{domain.toUpperCase()} INBOX</span>
                </div>
                <h1 className="text-xl font-semibold text-white">Create Encrypted Mailbox</h1>
                <p className="text-xs text-zinc-400">
                  Signed in as <strong className="text-zinc-200">{rigbyUser.name}</strong>. Your browser
                  will generate an RSA-OAEP-4096 keypair locally.
                </p>
              </div>

              <form onSubmit={handleSetupMailbox} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Email Address</Label>
                  <div className="flex items-center">
                    <Input
                      value={setupLocal}
                      onChange={(e) => setSetupLocal(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""))}
                      placeholder="username"
                      required
                      className="rounded-r-none bg-[#09090b] border-white/15 font-mono"
                    />
                    <span className="h-9 px-3 inline-flex items-center rounded-r-md border border-l-0 border-white/15 bg-white/[0.04] font-mono text-xs text-zinc-400">
                      @{domain}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Sender Display Name</Label>
                  <Input
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    placeholder="Your Name"
                    className="bg-[#09090b] border-white/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Mailbox Vault Password (min 8 chars)</Label>
                  <Input
                    type="password"
                    value={setupPass}
                    onChange={(e) => setSetupPass(e.target.value)}
                    placeholder="Encrypts your private key locally..."
                    required
                    minLength={8}
                    className="bg-[#09090b] border-white/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Confirm Vault Password</Label>
                  <Input
                    type="password"
                    value={setupPass2}
                    onChange={(e) => setSetupPass2(e.target.value)}
                    placeholder="Repeat vault password..."
                    required
                    minLength={8}
                    className="bg-[#09090b] border-white/15"
                  />
                </div>

                {setupErr && <p className="text-xs text-red-400">{setupErr}</p>}

                <Button type="submit" variant="brand" disabled={setupBusy} className="w-full">
                  <KeyRound className="h-4 w-4" />
                  <span>{setupBusy ? "Generating RSA-4096 keys..." : `Create ${setupLocal || "you"}@${domain}`}</span>
                </Button>
              </form>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  // --- 4. LOCKED VAULT PROMPT ---
  if (!privateKey) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b border-white/[0.08] h-14 px-4 sm:px-6 flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Mail</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={logout}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </Button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <Card className="max-w-md w-full">
            <CardContent className="p-6 sm:p-7 space-y-5">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#FF5A1F]">
                  <Lock className="h-3 w-3" />
                  <span>VAULT LOCKED</span>
                </div>
                <h1 className="text-xl font-semibold text-white">Unlock {mailbox.address}</h1>
                <p className="text-xs text-zinc-400">
                  Enter your {useRecovery ? "24-character Recovery Code" : "Mailbox Vault Password"} to
                  decrypt your RSA-4096 key locally in this browser.
                </p>
              </div>

              <form onSubmit={handleUnlockVault} className="space-y-3">
                <Input
                  type={useRecovery ? "text" : "password"}
                  value={unlockPass}
                  onChange={(e) => setUnlockPass(e.target.value)}
                  placeholder={useRecovery ? "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" : "Vault password..."}
                  autoFocus
                  required
                  className="bg-[#09090b] border-white/15 font-mono"
                />
                {unlockErr && <p className="text-xs text-red-400">{unlockErr}</p>}
                <Button type="submit" variant="brand" disabled={unlockBusy} className="w-full">
                  <Unlock className="h-4 w-4" />
                  <span>{unlockBusy ? "Deriving key (PBKDF2)..." : "Unlock Encrypted Inbox"}</span>
                </Button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setUseRecovery((v) => !v);
                  setUnlockPass("");
                  setUnlockErr("");
                }}
                className="text-xs text-zinc-500 hover:text-zinc-200 underline underline-offset-4 cursor-pointer"
              >
                {useRecovery ? "Use Vault Password instead" : "Forgot password? Unlock with Recovery Code"}
              </button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  // --- 5. FULL TUTA-STYLE 3-PANE WEBMAIL ---
  const navItems: { id: FolderId; label: string; icon: React.ElementType; badge?: number }[] = [
    { id: "inbox", label: "Inbox", icon: Inbox, badge: counts.inbox?.unread || 0 },
    { id: "starred", label: "Starred", icon: Star, badge: counts.starred?.total || 0 },
    { id: "sent", label: "Sent", icon: Send },
    { id: "drafts", label: "Drafts", icon: FileEdit, badge: counts.drafts?.total || 0 },
    { id: "archive", label: "Archive", icon: Archive },
    { id: "trash", label: "Trash", icon: Trash2 },
    { id: "aliases", label: "Aliases", icon: AtSign },
  ];

  return (
    <div className="h-screen flex flex-col bg-[#09090b] overflow-hidden">
      {/* Top Header */}
      <header className="h-14 border-b border-white/[0.08] px-3 sm:px-4 flex items-center justify-between gap-3 shrink-0 bg-[#0b0b0e]">
        <div className="flex items-center gap-2.5 min-w-0">
          <a href="https://rigby.lol" className="inline-flex items-center gap-2 shrink-0">
            <RigbyLogo className="h-4.5 w-auto" />
          </a>
          <span className="text-zinc-700">/</span>
          <span className="font-mono text-xs sm:text-sm text-white truncate">{mailbox.address}</span>
          <span className="hidden md:inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400 shrink-0">
            <Lock className="h-2.5 w-2.5" />
            RSA-4096 Unlocked
          </span>
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-md">
          {folder !== "aliases" && (
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search decrypted mail locally..."
                className="h-8 pl-8 text-xs bg-[#09090b] border-white/10"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {folder !== "aliases" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5"
              onClick={() => void loadFolder(folder)}
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetchingMail ? "animate-spin" : ""}`} />
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5"
            onClick={lockVault}
            title="Lock Vault"
          >
            <Lock className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline text-xs">Lock</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5"
            onClick={logout}
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Main 3-Pane Body */}
      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar */}
        <aside className="w-44 sm:w-52 border-r border-white/[0.08] bg-[#0b0b0e] p-3 flex flex-col gap-3 shrink-0">
          <Button
            type="button"
            variant="brand"
            size="sm"
            className="w-full h-9"
            onClick={() => openCompose()}
          >
            <PenSquare className="h-4 w-4" />
            <span>New Email</span>
          </Button>

          <nav className="space-y-0.5 flex-1">
            {navItems.map((it) => {
              const Icon = it.icon;
              const active = folder === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    setFolder(it.id);
                    setSelectedId(null);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#FF5A1F]/15 text-white border border-[#FF5A1F]/30"
                      : "text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent"
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-[#FF5A1F]" : "text-zinc-500"}`} />
                    <span>{it.label}</span>
                  </span>
                  {it.badge && it.badge > 0 ? (
                    <span className="font-mono text-[10px] rounded-full bg-white/10 px-1.5 py-0.5 text-zinc-200">
                      {it.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="pt-2 border-t border-white/[0.06] text-[10px] font-mono text-zinc-600 space-y-0.5">
            <div className="text-zinc-500">Zero-Access Storage</div>
            <div>AES-256-GCM + RSA-4096</div>
          </div>
        </aside>

        {/* Center + Right Content */}
        {folder === "aliases" ? (
          <div className="flex-1 min-w-0 overflow-hidden">
            <AliasesPanel externalEmail={externalEmail} domain={domain} />
          </div>
        ) : (
          <div className="flex-1 flex min-w-0">
            {/* Message List Pane */}
            <section
              className={`${
                selectedMsg ? "hidden lg:flex" : "flex"
              } w-full lg:w-80 xl:w-96 border-r border-white/[0.08] flex-col min-h-0`}
            >
              <div className="h-10 px-3.5 border-b border-white/[0.06] flex items-center justify-between text-xs text-zinc-400 shrink-0">
                <span className="capitalize font-medium text-zinc-200">{folder}</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {filteredMessages.length} {filteredMessages.length === 1 ? "message" : "messages"}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
                {filteredMessages.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Mail className="h-6 w-6 text-zinc-700 mx-auto" />
                    <p className="text-xs text-zinc-500">
                      {searchQ ? "No matching messages." : `Your ${folder} is empty.`}
                    </p>
                  </div>
                ) : (
                  filteredMessages.map((m) => {
                    const active = m.id === selectedId;
                    const peerAddr = folder === "sent" || folder === "drafts" ? m.to : m.from;
                    return (
                      <div
                        key={m.id}
                        onClick={() => void selectMessage(m)}
                        className={`p-3.5 cursor-pointer transition-colors space-y-1 ${
                          active
                            ? "bg-white/[0.07]"
                            : !m.isRead
                              ? "bg-[#FF5A1F]/[0.04] hover:bg-white/[0.05]"
                              : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!m.isRead && (
                              <span className="h-2 w-2 rounded-full bg-[#FF5A1F] shrink-0" />
                            )}
                            <span
                              className={`text-xs truncate ${
                                !m.isRead ? "font-semibold text-white" : "text-zinc-300"
                              }`}
                            >
                              {peerAddr}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {m.isE2E ? (
                              <span title="End-to-End Encrypted">
                                <Lock className="h-3 w-3 text-emerald-400" />
                              </span>
                            ) : (
                              <span title="Zero-Access Encrypted">
                                <Shield className="h-3 w-3 text-sky-400/80" />
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-zinc-500">
                              {formatShortDate(m.createdAt)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`text-xs truncate ${
                              !m.isRead ? "font-semibold text-zinc-100" : "text-zinc-300"
                            }`}
                          >
                            {m.subject}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {m.hasAttachments && <Paperclip className="h-3 w-3 text-zinc-500" />}
                            <button
                              type="button"
                              onClick={(e) => void toggleStar(m, e)}
                              className="cursor-pointer"
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${
                                  m.isStarred
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-zinc-700 hover:text-zinc-400"
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-zinc-500 truncate">
                          {m.text.replace(/\s+/g, " ").slice(0, 110)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Message Reader Pane */}
            <section
              className={`${
                selectedMsg ? "flex" : "hidden lg:flex"
              } flex-1 flex-col min-w-0 min-h-0 bg-[#09090b]`}
            >
              {!selectedMsg ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2">
                  <Lock className="h-7 w-7 text-zinc-700" />
                  <p className="text-sm text-zinc-400">Select an encrypted message to read</p>
                  <p className="text-xs text-zinc-600 font-mono">
                    All subjects, bodies &amp; attachments are decrypted locally in your browser
                  </p>
                </div>
              ) : (
                <>
                  {/* Reader Action Bar */}
                  <div className="h-11 px-4 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="lg:hidden h-7 px-2 text-xs"
                        onClick={() => setSelectedId(null)}
                      >
                        ← Back
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() =>
                          openCompose({
                            to: selectedMsg.folder === "sent" ? selectedMsg.to : selectedMsg.from,
                            subject: selectedMsg.subject.toLowerCase().startsWith("re:")
                              ? selectedMsg.subject
                              : `Re: ${selectedMsg.subject}`,
                            body: `\n\n--- On ${new Date(selectedMsg.createdAt * 1000).toLocaleString()}, ${selectedMsg.from} wrote ---\n${selectedMsg.text
                              .split("\n")
                              .map((l) => `> ${l}`)
                              .join("\n")}`,
                            replyTo: selectedMsg.messageIdHdr,
                          })
                        }
                      >
                        <Reply className="h-3.5 w-3.5" />
                        <span>Reply</span>
                      </Button>
                      {selectedMsg.folder !== "archive" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => void moveMessage(selectedMsg, "archive")}
                        >
                          <Archive className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Archive</span>
                        </Button>
                      )}
                      {selectedMsg.folder !== "trash" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs text-red-400 hover:text-red-300"
                          onClick={() => void moveMessage(selectedMsg, "trash")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Trash</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => void purgeMessage(selectedMsg)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete Forever</span>
                        </Button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleStar(selectedMsg)}
                      className="p-1.5 cursor-pointer"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          selectedMsg.isStarred ? "fill-amber-400 text-amber-400" : "text-zinc-500"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Reader Content */}
                  <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5">
                    <div className="space-y-2 border-b border-white/[0.08] pb-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedMsg.isE2E ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                            <Lock className="h-2.5 w-2.5" />
                            End-to-End Encrypted
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 border border-sky-500/30 px-2 py-0.5 font-mono text-[10px] text-sky-400">
                            <Shield className="h-2.5 w-2.5" />
                            Zero-Access Stored (External SMTP)
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-zinc-500">
                          {new Date(selectedMsg.createdAt * 1000).toLocaleString()}
                        </span>
                      </div>

                      <h1 className="text-xl font-semibold text-white">{selectedMsg.subject}</h1>
                      <div className="text-xs font-mono text-zinc-400 space-y-0.5">
                        <div>
                          <span className="text-zinc-600">From:</span> {selectedMsg.from}
                        </div>
                        <div>
                          <span className="text-zinc-600">To:</span> {selectedMsg.to}
                        </div>
                      </div>
                    </div>

                    {/* Spy-pixel remote image blocker banner */}
                    {sanitizedSelected && sanitizedSelected.blockedImages > 0 && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 flex items-center justify-between gap-3 text-xs text-amber-200">
                        <span className="inline-flex items-center gap-2">
                          <ImageOff className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Blocked {sanitizedSelected.blockedImages} remote image(s) to prevent spy-pixel tracking.
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() =>
                            setAllowImagesFor((prev) => ({ ...prev, [selectedMsg.id]: true }))
                          }
                        >
                          Load Images
                        </Button>
                      </div>
                    )}

                    {/* Message Body */}
                    {sanitizedSelected ? (
                      <div
                        className="prose prose-invert prose-sm max-w-none text-zinc-200 break-words leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: sanitizedSelected.html }}
                      />
                    ) : (
                      <div className="whitespace-pre-wrap text-sm text-zinc-200 leading-relaxed break-words">
                        {selectedMsg.text}
                      </div>
                    )}

                    {/* Attachments */}
                    {selectedMsg.attachments && selectedMsg.attachments.length > 0 && (
                      <div className="pt-4 border-t border-white/[0.08] space-y-2">
                        <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Decrypted Attachments ({selectedMsg.attachments.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {selectedMsg.attachments.map((att, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => downloadAttachment(att)}
                              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0c0c0f] hover:border-white/25 px-3 py-1.5 text-xs text-zinc-200 cursor-pointer"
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
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Compose Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0c0c0f] shadow-2xl flex flex-col max-h-[90vh]">
            <div className="h-12 px-4 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-white">New Encrypted Email</span>
                {compInternalPubKey ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                    <Lock className="h-2.5 w-2.5" />
                    E2E (@{domain})
                  </span>
                ) : compExternalE2E ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FF5A1F]/15 border border-[#FF5A1F]/40 px-2 py-0.5 font-mono text-[10px] text-[#FF5A1F]">
                    <KeyRound className="h-2.5 w-2.5" />
                    Confidential Password E2E
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              <div className="space-y-2">
                <Input
                  value={compTo}
                  onChange={(e) => setCompTo(e.target.value)}
                  placeholder={`To: recipient@example.com or friend@${domain}`}
                  className="bg-[#09090b] border-white/10 text-sm"
                />
                <Input
                  value={compSubject}
                  onChange={(e) => setCompSubject(e.target.value)}
                  placeholder="Subject"
                  className="bg-[#09090b] border-white/10 text-sm"
                />
              </div>

              {/* External Tuta-style Password E2E toggle */}
              {!compInternalPubKey && compTo.includes("@") && (
                <div className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3 space-y-2.5">
                  <label
                    htmlFor="mail-ext-e2e"
                    className="flex items-center justify-between gap-2 cursor-pointer select-none"
                  >
                    <span className="text-xs text-zinc-300 flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-[#FF5A1F]" />
                      <span>Encrypt external email with a shared password (Tuta-style)</span>
                    </span>
                    <Checkbox
                      id="mail-ext-e2e"
                      checked={compExternalE2E}
                      onCheckedChange={(v) => setCompExternalE2E(v === true)}
                    />
                  </label>
                  {compExternalE2E && (
                    <div className="grid sm:grid-cols-2 gap-2">
                      <Input
                        type="password"
                        value={compExtPassword}
                        onChange={(e) => setCompExtPassword(e.target.value)}
                        placeholder="Shared password..."
                        className="h-8 text-xs bg-[#0c0c0f] border-white/15"
                      />
                      <Input
                        value={compExtHint}
                        onChange={(e) => setCompExtHint(e.target.value)}
                        placeholder="Optional password hint..."
                        className="h-8 text-xs bg-[#0c0c0f] border-white/15"
                      />
                    </div>
                  )}
                </div>
              )}

              <textarea
                value={compBody}
                onChange={(e) => setCompBody(e.target.value)}
                rows={10}
                placeholder="Write your message..."
                className="w-full rounded-lg border border-white/10 bg-[#09090b] p-3 text-sm text-zinc-100 outline-none focus:border-white/25 resize-y"
              />

              {compAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {compAttachments.map((att, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#09090b] px-2 py-1 text-xs text-zinc-300"
                    >
                      <Paperclip className="h-3 w-3 text-zinc-500" />
                      <span className="truncate max-w-[160px]">{att.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCompAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {compErr && <p className="text-xs text-red-400">{compErr}</p>}
            </div>

            <div className="px-4 py-3 border-t border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-md border border-white/10 hover:border-white/25 px-2.5 py-1.5 text-xs text-zinc-300 cursor-pointer">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>Attach</span>
                  <input type="file" multiple onChange={handleAttachFiles} className="hidden" />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={compBusy}
                  onClick={() => void handleSend(true)}
                >
                  Save Draft
                </Button>
              </div>

              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={compBusy}
                onClick={() => void handleSend(false)}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{compBusy ? "Encrypting & sending..." : "Send"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-lg border border-white/15 bg-[#121216] px-4 py-2.5 text-xs text-zinc-100 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
