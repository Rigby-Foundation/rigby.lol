"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Check, ExternalLink, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { useRigbyId } from "./id-shell";

interface AuthorizeInfo {
  authenticated: boolean;
  autoApproved?: boolean;
  redirectUrl?: string;
  user?: { username: string; display_name: string; email: string | null };
  client?: {
    client_id: string;
    name: string;
    description: string;
    homepage_url: string;
    is_first_party: boolean;
  };
  scopes?: string[];
  error?: string;
}

const SCOPE_DESCRIPTIONS: Record<string, { en: string; ru: string }> = {
  openid: {
    en: "Verify your unique RigbyID identity (sub)",
    ru: "Подтвердить ваш уникальный идентификатор RigbyID (sub)",
  },
  profile: {
    en: "Read your username, display name, and account role",
    ru: "Прочитать ваш никнейм, отображаемое имя и роль аккаунта",
  },
  email: {
    en: "Read your email address (if configured on your RigbyID)",
    ru: "Прочитать ваш email (если он указан в RigbyID)",
  },
};

export function AuthorizeClient() {
  const sp = useSearchParams();
  const { lang } = useRigbyId();
  const [info, setInfo] = React.useState<AuthorizeInfo | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const queryString = sp.toString();

  React.useEffect(() => {
    let active = true;
    fetch(`/api/oauth/authorize?${queryString}`, { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as AuthorizeInfo;
        if (!active) return;
        if (!r.ok || d.error) {
          setError(d.error || "Invalid authorization request.");
          return;
        }
        if (!d.authenticated) {
          const next = `/oauth/authorize?${queryString}`;
          window.location.href = `/login?next=${encodeURIComponent(next)}`;
          return;
        }
        if (d.autoApproved && d.redirectUrl) {
          window.location.href = d.redirectUrl;
          return;
        }
        setInfo(d);
      })
      .catch(() => {
        if (active) setError("Could not validate OAuth authorization request.");
      });
    return () => {
      active = false;
    };
  }, [queryString]);

  const submitDecision = async (decision: "allow" | "deny") => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/oauth/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          client_id: sp.get("client_id"),
          redirect_uri: sp.get("redirect_uri"),
          scope: sp.get("scope") || "openid profile",
          state: sp.get("state") || "",
          nonce: sp.get("nonce") || "",
          code_challenge: sp.get("code_challenge") || "",
          code_challenge_method: sp.get("code_challenge_method") || "",
        }),
      });
      const data = (await res.json()) as { redirectUrl?: string; error?: string };
      if (!res.ok || !data.redirectUrl) {
        throw new Error(data.error || "Authorization failed");
      }
      window.location.href = data.redirectUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete authorization");
      setBusy(false);
    }
  };

  if (error) {
    return (
      <Card className="max-w-md mx-auto">
        <CardContent className="p-6 text-center space-y-3">
          <ShieldAlert className="h-8 w-8 text-red-400 mx-auto" />
          <h1 className="text-lg font-semibold text-white">Authorization Error</h1>
          <p className="text-xs text-zinc-400 leading-relaxed">{error}</p>
        </CardContent>
      </Card>
    );
  }

  if (!info || !info.client) {
    return (
      <div className="py-16 text-center font-mono text-xs text-zinc-500">
        {lang === "ru" ? "Авторизация RigbyID..." : "Authorizing with RigbyID..."}
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-5">
      <Card>
        <CardContent className="p-6 space-y-5">
          <div className="space-y-2 text-center">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.1] bg-[#09090b]">
              <ShieldCheck className="h-5 w-5 text-[#FF5A1F]" />
            </div>
            <h1 className="text-lg font-semibold text-white">
              {lang === "ru"
                ? `Разрешить доступ ${info.client.name}?`
                : `Authorize ${info.client.name}?`}
            </h1>
            {info.client.description && (
              <p className="text-xs text-zinc-400">{info.client.description}</p>
            )}
            <div className="flex items-center justify-center gap-2 pt-1">
              {info.client.is_first_party ? (
                <Badge variant="default" className="text-[10px] border-emerald-500/40 text-emerald-300">
                  Official Rigby App
                </Badge>
              ) : (
                <Badge variant="muted" className="text-[10px]">
                  Third-party OIDC App
                </Badge>
              )}
              {info.client.homepage_url && (
                <a
                  href={info.client.homepage_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400 hover:text-white"
                >
                  <span>{info.client.homepage_url.replace(/^https?:\/\//, "")}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3.5 text-xs">
            <div className="text-zinc-500">
              {lang === "ru" ? "Вы входите как:" : "Signing in as:"}
            </div>
            <div className="mt-1 font-semibold text-white">
              {info.user?.display_name}{" "}
              <span className="font-mono font-normal text-zinc-400">@{info.user?.username}</span>
            </div>
            {info.user?.email && (
              <div className="font-mono text-[11px] text-zinc-500 mt-0.5">{info.user.email}</div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-zinc-400">
              {lang === "ru" ? "Запрошенные права:" : "This application will be able to:"}
            </div>
            <ul className="space-y-1.5">
              {(info.scopes || []).map((scope) => (
                <li
                  key={scope}
                  className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-[#09090b] px-3 py-2 text-xs text-zinc-300"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-mono text-white mr-1.5">{scope}</span>
                    <span className="text-zinc-400">
                      {SCOPE_DESCRIPTIONS[scope]
                        ? lang === "ru"
                          ? SCOPE_DESCRIPTIONS[scope].ru
                          : SCOPE_DESCRIPTIONS[scope].en
                        : scope}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => submitDecision("deny")}
            >
              <X className="h-4 w-4" />
              <span>{lang === "ru" ? "Отклонить" : "Deny"}</span>
            </Button>
            <Button
              type="button"
              variant="brand"
              disabled={busy}
              onClick={() => submitDecision("allow")}
            >
              <Check className="h-4 w-4" />
              <span>{lang === "ru" ? "Разрешить" : "Allow"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
