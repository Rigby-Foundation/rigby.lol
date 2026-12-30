"use client";

import * as React from "react";
import Link from "next/link";
import {
  AppWindow,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Crown,
  Fingerprint,
  History,
  KeyRound,
  Laptop,
  Mail,
  Map as MapIcon,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { AuthCard } from "./auth-card";
import { useRigbyId } from "./id-shell";

interface SessionRow {
  id: string;
  user_agent: string;
  ip_address: string;
  created_at: string;
  last_seen_at: string;
  current: boolean;
}

interface ConsentRow {
  client_id: string;
  name: string;
  description: string;
  homepage_url: string;
  is_first_party: boolean;
  scopes: string[];
  updated_at: string;
}

interface AuditRow {
  id: string;
  event: string;
  detail: string;
  ip_address: string;
  created_at: string;
}

const ECOSYSTEM_APPS = [
  { name: "Rigby Search", href: "https://search.rigby.lol", icon: Search, desc: "Independent web search engine" },
  { name: "Rigby Chess", href: "https://chess.rigby.lol", icon: Crown, desc: "Live chess, bots, puzzles & review" },
  { name: "Rigby Mail", href: "https://mail.rigby.lol", icon: Mail, desc: "Private @rigby.lol aliases" },
  { name: "Rigby Drop", href: "https://drop.rigby.lol", icon: Upload, desc: "Zero-knowledge encrypted drops & P2P" },
  { name: "Rigby Maps", href: "https://maps.rigby.lol", icon: MapIcon, desc: "Tactical & measurement maps" },
];

export function AccountClient() {
  const { user, passkeys, loading, lang, refreshAuth, registerPasskeyOnDevice } = useRigbyId();

  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [profileMsg, setProfileMsg] = React.useState("");
  const [profileErr, setProfileErr] = React.useState("");

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [pwMsg, setPwMsg] = React.useState("");

  const [sessions, setSessions] = React.useState<SessionRow[]>([]);
  const [consents, setConsents] = React.useState<ConsentRow[]>([]);
  const [logs, setLogs] = React.useState<AuditRow[]>([]);

  // TOTP setup state
  const [totpSetup, setTotpSetup] = React.useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = React.useState("");
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [totpMsg, setTotpMsg] = React.useState("");
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [pkMsg, setPkMsg] = React.useState("");

  const loadAccountData = React.useCallback(async () => {
    const [sRes, cRes, aRes] = await Promise.all([
      fetch("/api/account/sessions", { cache: "no-store" }),
      fetch("/api/account/consents", { cache: "no-store" }),
      fetch("/api/account/audit", { cache: "no-store" }),
    ]);
    if (sRes.ok) setSessions((await sRes.json()).sessions || []);
    if (cRes.ok) setConsents((await cRes.json()).consents || []);
    if (aRes.ok) setLogs((await aRes.json()).logs || []);
  }, []);

  React.useEffect(() => {
    if (!user) return;
    setDisplayName(user.display_name || user.username);
    setEmail(user.email || "");
    setBio(user.bio || "");
    loadAccountData();
  }, [user, loadAccountData]);

  const copyText = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1400);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return <div className="py-16 text-center font-mono text-xs text-zinc-500">Loading RigbyID...</div>;
  }

  if (!user) {
    return <AuthCard />;
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg("");
    setProfileErr("");
    const res = await fetch("/api/account/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName, email, bio }),
    });
    const d = await res.json();
    if (!res.ok) setProfileErr(d.error || "Failed to update profile");
    else {
      setProfileMsg(lang === "ru" ? "Профиль сохранён." : "Profile saved.");
      await refreshAuth();
      await loadAccountData();
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg("");
    const res = await fetch("/api/account/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const d = await res.json();
    if (!res.ok) setPwMsg(d.error || "Failed to change password");
    else {
      setCurrentPassword("");
      setNewPassword("");
      setPwMsg(lang === "ru" ? "Пароль обновлён." : "Password updated.");
      await loadAccountData();
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {user.display_name}
            </h1>
            <Badge variant="default" className="font-mono text-xs">
              @{user.username}
            </Badge>
            {user.role === "admin" && (
              <Badge variant="default" className="text-[10px] border-[#FF5A1F]/40 text-[#FF5A1F]">
                admin
              </Badge>
            )}
          </div>
          <p className="font-mono text-xs text-zinc-500">
            sub: {user.id}
            {user.email ? ` · ${user.email}` : ""}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/developer">
            <Code2 className="h-3.5 w-3.5" />
            <span>{lang === "ru" ? "OAuth2 / OIDC приложения" : "Developer OAuth2 Apps"}</span>
          </Link>
        </Button>
      </div>

      {/* Ecosystem Apps Launcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {ECOSYSTEM_APPS.map((app) => {
          const Icon = app.icon;
          return (
            <a
              key={app.name}
              href={app.href}
              className="group rounded-xl border border-white/[0.08] bg-[#0c0c0f] hover:bg-[#111115] hover:border-white/20 transition-colors p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between">
                <Icon className="h-4 w-4 text-zinc-400 group-hover:text-white transition-colors" />
                <ArrowUpRight className="h-3.5 w-3.5 text-zinc-600 group-hover:text-white transition-colors" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">{app.name}</div>
                <div className="text-xs text-zinc-500 mt-0.5">{app.desc}</div>
              </div>
            </a>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Profile + Password */}
        <div className="space-y-6">
          <Card>
            <CardContent className="p-6 space-y-4">
              <h2 className="text-base font-semibold text-white">
                {lang === "ru" ? "Профиль RigbyID" : "RigbyID Profile"}
              </h2>
              <form onSubmit={saveProfile} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-display">{lang === "ru" ? "Имя" : "Display name"}</Label>
                  <Input
                    id="prof-display"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-email">
                    {lang === "ru" ? "Email (для Rigby Mail и OIDC)" : "Email (used by Rigby Mail & OIDC)"}
                  </Label>
                  <Input
                    id="prof-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-bio">{lang === "ru" ? "О себе" : "Bio"}</Label>
                  <Input
                    id="prof-bio"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Optional short bio"
                  />
                </div>
                {profileErr && <p className="text-xs text-red-400">{profileErr}</p>}
                {profileMsg && <p className="text-xs text-emerald-400">{profileMsg}</p>}
                <Button type="submit" variant="brand" size="sm">
                  {lang === "ru" ? "Сохранить профиль" : "Save Profile"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-zinc-400" />
                <h2 className="text-base font-semibold text-white">
                  {lang === "ru" ? "Сменить пароль" : "Change Password"}
                </h2>
              </div>
              <form onSubmit={changePassword} className="space-y-3">
                <Input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={lang === "ru" ? "Текущий пароль" : "Current password"}
                  required
                />
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={lang === "ru" ? "Новый пароль (мин. 8 символов)" : "New password (min 8 chars)"}
                  required
                />
                {pwMsg && <p className="text-xs text-zinc-300">{pwMsg}</p>}
                <Button type="submit" variant="outline" size="sm">
                  {lang === "ru" ? "Обновить пароль" : "Update Password"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Security: Passkeys + TOTP 2FA */}
        <div className="space-y-6">
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Fingerprint className="h-4 w-4 text-[#FF5A1F]" />
                  <h2 className="text-base font-semibold text-white">Passkeys (WebAuthn)</h2>
                </div>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={async () => {
                    setPkMsg("");
                    const r = await registerPasskeyOnDevice();
                    setPkMsg(r.ok ? "Passkey added!" : r.error || "Failed");
                    if (r.ok) loadAccountData();
                  }}
                >
                  {lang === "ru" ? "Добавить Passkey" : "Add Passkey"}
                </Button>
              </div>
              {pkMsg && <p className="text-xs text-zinc-300">{pkMsg}</p>}
              {passkeys.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  {lang === "ru"
                    ? "Нет зарегистрированных Passkey. Добавьте Touch ID, Face ID или аппаратный ключ."
                    : "No passkeys registered yet. Add Touch ID, Face ID, Windows Hello, or a hardware key."}
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
                  {passkeys.map((pk) => (
                    <div key={pk.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div>
                        <div className="font-medium text-white">{pk.device_name}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          Added {new Date(pk.created_at).toLocaleDateString()}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-zinc-500 hover:text-red-400"
                        onClick={async () => {
                          await fetch(`/api/auth/passkeys/${pk.id}`, { method: "DELETE" });
                          await refreshAuth();
                          await loadAccountData();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-base font-semibold text-white">
                    {lang === "ru" ? "2FA Аутентификатор (TOTP)" : "Authenticator 2FA (TOTP)"}
                  </h2>
                </div>
                {user.totp_enabled ? (
                  <Badge variant="default" className="text-[10px] border-emerald-500/40 text-emerald-300">
                    Enabled
                  </Badge>
                ) : (
                  <Badge variant="muted" className="text-[10px]">
                    Off
                  </Badge>
                )}
              </div>

              {user.totp_enabled ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-400">
                    {lang === "ru"
                      ? "Вход по паролю защищён 6-значным TOTP-кодом."
                      : "Password sign-ins require a 6-digit code from your authenticator app."}
                  </p>
                  {recoveryCodes && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-amber-200">
                        Save your recovery codes now (shown once):
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-white">
                        {recoveryCodes.map((c) => (
                          <span key={c} className="rounded bg-[#09090b] px-2 py-1">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={async () => {
                      await fetch("/api/account/totp", { method: "DELETE" });
                      setRecoveryCodes(null);
                      setTotpSetup(null);
                      await refreshAuth();
                      await loadAccountData();
                    }}
                  >
                    {lang === "ru" ? "Отключить 2FA" : "Disable 2FA"}
                  </Button>
                </div>
              ) : totpSetup ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-400">
                    Add this secret key to Google Authenticator, 1Password, or Bitwarden, then enter the 6-digit code below:
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#09090b] px-3 py-2 font-mono text-xs text-white">
                    <span className="truncate">{totpSetup.secret}</span>
                    <button
                      type="button"
                      onClick={() => copyText("totp-secret", totpSetup.secret)}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {copiedKey === "totp-secret" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456"
                      className="font-mono h-9"
                    />
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={async () => {
                        setTotpMsg("");
                        const res = await fetch("/api/account/totp", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ code: totpCode }),
                        });
                        const d = await res.json();
                        if (!res.ok) setTotpMsg(d.error || "Invalid code");
                        else {
                          setRecoveryCodes(d.recoveryCodes || []);
                          setTotpSetup(null);
                          setTotpCode("");
                          await refreshAuth();
                          await loadAccountData();
                        }
                      }}
                    >
                      Verify
                    </Button>
                  </div>
                  {totpMsg && <p className="text-xs text-red-400">{totpMsg}</p>}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const res = await fetch("/api/account/totp", { method: "POST" });
                    if (res.ok) setTotpSetup(await res.json());
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{lang === "ru" ? "Настроить 2FA" : "Set up Authenticator 2FA"}</span>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Connected OAuth Apps + Active Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <AppWindow className="h-4 w-4 text-zinc-400" />
              <h2 className="text-base font-semibold text-white">
                {lang === "ru" ? "Подключённые приложения" : "Authorized Apps"}
              </h2>
            </div>
            {consents.length === 0 ? (
              <p className="text-xs text-zinc-500">
                {lang === "ru"
                  ? "Вы ещё не авторизовывали приложения через RigbyID."
                  : "You haven't signed into any apps with RigbyID yet."}
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
                {consents.map((c) => (
                  <div key={c.client_id} className="flex items-center justify-between gap-3 px-3.5 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white truncate">{c.name}</span>
                        {c.is_first_party && (
                          <Badge variant="default" className="text-[10px]">Rigby</Badge>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500 mt-0.5">
                        scopes: {c.scopes.join(", ")}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-zinc-400 hover:text-red-400"
                      onClick={async () => {
                        await fetch(`/api/account/consents?clientId=${encodeURIComponent(c.client_id)}`, {
                          method: "DELETE",
                        });
                        await loadAccountData();
                      }}
                    >
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-zinc-400" />
                <h2 className="text-base font-semibold text-white">
                  {lang === "ru" ? "Активные сессии" : "Active Sessions"}
                </h2>
              </div>
              {sessions.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-zinc-400 hover:text-red-400"
                  onClick={async () => {
                    await fetch("/api/account/sessions?allOthers=1", { method: "DELETE" });
                    await loadAccountData();
                  }}
                >
                  Revoke others
                </Button>
              )}
            </div>
            <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b] max-h-60 overflow-y-auto">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-zinc-200 truncate">{s.user_agent}</span>
                      {s.current && (
                        <Badge variant="default" className="text-[10px] border-emerald-500/40 text-emerald-300 shrink-0">
                          Current
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 mt-0.5">
                      {s.ip_address || "—"} · {new Date(s.last_seen_at).toLocaleString()}
                    </div>
                  </div>
                  {!s.current && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-zinc-500 hover:text-red-400 shrink-0"
                      onClick={async () => {
                        await fetch(`/api/account/sessions?id=${encodeURIComponent(s.id)}`, {
                          method: "DELETE",
                        });
                        await loadAccountData();
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Security Audit Log */}
      <Card>
        <CardContent className="p-6 space-y-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-zinc-400" />
            <h2 className="text-base font-semibold text-white">
              {lang === "ru" ? "Журнал безопасности" : "Security Audit Log"}
            </h2>
          </div>
          <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b] max-h-56 overflow-y-auto">
            {logs.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-[11px] text-zinc-500">{l.event}</span>
                  <span className="text-zinc-300 truncate">{l.detail}</span>
                </div>
                <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                  {new Date(l.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
