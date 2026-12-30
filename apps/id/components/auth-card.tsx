"use client";

import * as React from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { useRigbyId } from "./id-shell";

export function AuthCard({ nextUrl }: { nextUrl?: string }) {
  const { lang, refreshAuth, registerPasskeyOnDevice } = useRigbyId();
  const [mode, setMode] = React.useState<"login" | "register">("login");
  const [identifier, setIdentifier] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [pendingToken, setPendingToken] = React.useState<string | null>(null);
  const [totpCode, setTotpCode] = React.useState("");
  const [passkeyPrompt, setPasskeyPrompt] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const finishRedirect = React.useCallback(async () => {
    await refreshAuth();
    if (nextUrl && nextUrl.startsWith("/") && !nextUrl.startsWith("//")) {
      window.location.href = nextUrl;
    }
  }, [nextUrl, refreshAuth]);

  const handlePasskeyLogin = async () => {
    setError("");
    setBusy(true);
    try {
      const optRes = await fetch("/api/auth/passkey/login/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim() || undefined }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) throw new Error(optData.error || "Passkey login failed");

      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verRes = await fetch("/api/auth/passkey/login/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: optData.challengeId, response: assertion }),
      });
      const verData = await verRes.json();
      if (!verRes.ok) throw new Error(verData.error || "Passkey verification failed");

      await finishRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (pendingToken) {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pendingToken, totpCode: totpCode.trim() }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "2FA failed");
        await finishRedirect();
        return;
      }

      if (mode === "login") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: identifier.trim(), password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Sign in failed");
        if (data.requiresTotp && data.pendingToken) {
          setPendingToken(data.pendingToken);
          return;
        }
        await finishRedirect();
      } else {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: identifier.trim(),
            displayName: displayName.trim() || undefined,
            email: email.trim() || undefined,
            password,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Registration failed");
        if (nextUrl) {
          await finishRedirect();
        } else {
          setPasskeyPrompt(true);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-6">
      <div className="text-center space-y-2">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.1] bg-[#0c0c0f]">
          <ShieldCheck className="h-5 w-5 text-[#FF5A1F]" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          {passkeyPrompt
            ? lang === "ru"
              ? "Добавить Passkey"
              : "Add a Passkey"
            : pendingToken
            ? lang === "ru"
              ? "Двухфакторная проверка"
              : "Two-Factor Verification"
            : mode === "login"
            ? lang === "ru"
              ? "Вход в RigbyID"
              : "Sign in to RigbyID"
            : lang === "ru"
            ? "Создать RigbyID"
            : "Create your RigbyID"}
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400">
          {lang === "ru"
            ? "Единый аккаунт для Rigby Chess, Mail, Drop, Maps и OIDC-приложений."
            : "One account for Rigby Chess, Mail, Drop, Maps, and OIDC apps."}
        </p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-5">
          {passkeyPrompt ? (
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                {lang === "ru"
                  ? "Аккаунт RigbyID создан! Добавьте Passkey (Touch ID / Face ID / Windows Hello), чтобы входить в один клик."
                  : "RigbyID created! Add a Passkey (Touch ID, Face ID, Windows Hello, or hardware key) for instant passwordless sign-in."}
              </p>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="brand"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await registerPasskeyOnDevice();
                    setBusy(false);
                    if (!r.ok) setError(r.error || "Failed");
                    else await finishRedirect();
                  }}
                >
                  <Fingerprint className="h-4 w-4" />
                  <span>{lang === "ru" ? "Зарегистрировать Passkey" : "Register Passkey"}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => finishRedirect()}
                >
                  {lang === "ru" ? "Пропустить" : "Skip for now"}
                </Button>
              </div>
            </div>
          ) : pendingToken ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="totp-code">
                  {lang === "ru"
                    ? "6-значный код или резервный код"
                    : "6-digit authenticator or recovery code"}
                </Label>
                <Input
                  id="totp-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  autoFocus
                  className="font-mono text-center tracking-widest"
                  required
                />
              </div>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <Button type="submit" variant="brand" disabled={busy} className="w-full">
                {lang === "ru" ? "Подтвердить" : "Verify & Continue"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  setPendingToken(null);
                  setTotpCode("");
                  setError("");
                }}
              >
                {lang === "ru" ? "Назад" : "Back"}
              </Button>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#09090b] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium cursor-pointer ${
                    mode === "login" ? "bg-white text-[#09090b]" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {lang === "ru" ? "Вход" : "Sign in"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError("");
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium cursor-pointer ${
                    mode === "register" ? "bg-white text-[#09090b]" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {lang === "ru" ? "Регистрация" : "Create account"}
                </button>
              </div>

              {mode === "login" && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={handlePasskeyLogin}
                    className="w-full"
                  >
                    <Fingerprint className="h-4 w-4 text-[#FF5A1F]" />
                    <span>
                      {lang === "ru" ? "Войти через Passkey" : "Continue with Passkey"}
                    </span>
                  </Button>
                  <div className="relative flex items-center justify-center text-[11px] text-zinc-500">
                    <span className="border-t border-white/[0.08] flex-1" />
                    <span className="px-2 uppercase tracking-wider">or</span>
                    <span className="border-t border-white/[0.08] flex-1" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="id-identifier">
                    {mode === "login"
                      ? lang === "ru"
                        ? "Никнейм или email"
                        : "Username or email"
                      : lang === "ru"
                      ? "Никнейм"
                      : "Username"}
                  </Label>
                  <Input
                    id="id-identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="username"
                    autoComplete="username"
                    required
                  />
                </div>

                {mode === "register" && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="id-display">
                        {lang === "ru" ? "Отображаемое имя (опц.)" : "Display name (optional)"}
                      </Label>
                      <Input
                        id="id-display"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="id-email">
                        {lang === "ru"
                          ? "Email (опц., нужен для Rigby Mail)"
                          : "Email (optional, used by Rigby Mail)"}
                      </Label>
                      <Input
                        id="id-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="id-password">{lang === "ru" ? "Пароль" : "Password"}</Label>
                  <Input
                    id="id-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    required
                  />
                </div>

                {error && <p className="text-xs text-red-400">{error}</p>}

                <Button type="submit" variant="brand" disabled={busy} className="w-full">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>
                    {mode === "login"
                      ? lang === "ru"
                        ? "Войти"
                        : "Sign in"
                      : lang === "ru"
                      ? "Создать RigbyID"
                      : "Create RigbyID"}
                  </span>
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
