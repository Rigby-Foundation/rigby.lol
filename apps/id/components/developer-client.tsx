"use client";

import * as React from "react";
import { Check, Code2, Copy, KeyRound, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Checkbox } from "@rigby/ui/components/checkbox";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { Textarea } from "@rigby/ui/components/textarea";
import { AuthCard } from "./auth-card";
import { useRigbyId } from "./id-shell";

interface OAuthApp {
  id: string;
  client_id: string;
  name: string;
  description: string;
  homepage_url: string;
  redirect_uris: string[];
  is_public: boolean;
  is_first_party: boolean;
  created_at: string;
}

export function DeveloperClient() {
  const { user, loading, lang } = useRigbyId();
  const [apps, setApps] = React.useState<OAuthApp[]>([]);
  const [isAdmin, setIsAdmin] = React.useState(false);

  // Create form state
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [homepageUrl, setHomepageUrl] = React.useState("");
  const [redirectUris, setRedirectUris] = React.useState("");
  const [isPublic, setIsPublic] = React.useState(false);
  const [isFirstParty, setIsFirstParty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  // One-time revealed secret banner
  const [revealedSecret, setRevealedSecret] = React.useState<{
    clientId: string;
    secret: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const loadApps = React.useCallback(async () => {
    const res = await fetch("/api/developer/apps", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setApps(data.apps || []);
      setIsAdmin(Boolean(data.isAdmin));
    }
  }, []);

  React.useEffect(() => {
    if (user) loadApps();
  }, [user, loadApps]);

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
    return <div className="py-16 text-center font-mono text-xs text-zinc-500">Loading...</div>;
  }
  if (!user) {
    return <AuthCard nextUrl="/developer" />;
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/developer/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          homepageUrl,
          redirectUris,
          isPublic,
          isFirstParty,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create app");
      if (data.clientSecret) {
        setRevealedSecret({ clientId: data.app.client_id, secret: data.clientSecret });
      }
      setName("");
      setDescription("");
      setHomepageUrl("");
      setRedirectUris("");
      setIsPublic(false);
      setIsFirstParty(false);
      await loadApps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create app");
    } finally {
      setBusy(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "https://id.rigby.lol";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          {lang === "ru" ? "Портал разработчиков OAuth 2.0 / OIDC" : "OAuth 2.0 / OIDC Developer Portal"}
        </h1>
        <p className="mt-1.5 text-sm text-zinc-400">
          {lang === "ru"
            ? "Подключайте веб-сайты, бэкенды и десктопные приложения к RigbyID через стандартный OpenID Connect + PKCE."
            : "Connect web apps, backends, and desktop clients to RigbyID using standard OpenID Connect + PKCE."}
        </p>
      </div>

      {/* OIDC Discovery Reference */}
      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Code2 className="h-3.5 w-3.5" />
            <span>OpenID Connect Endpoints</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs font-mono">
            {[
              { label: "Discovery", url: `${origin}/.well-known/openid-configuration` },
              { label: "JWKS (RS256)", url: `${origin}/.well-known/jwks.json` },
              { label: "Authorize", url: `${origin}/oauth/authorize` },
              { label: "Token", url: `${origin}/oauth/token` },
              { label: "UserInfo", url: `${origin}/oauth/userinfo` },
              { label: "Revoke", url: `${origin}/oauth/revoke` },
            ].map((ep) => (
              <div
                key={ep.label}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#09090b] px-3 py-2"
              >
                <div className="min-w-0 truncate">
                  <span className="text-zinc-500 mr-2">{ep.label}:</span>
                  <span className="text-zinc-200">{ep.url}</span>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(ep.label, ep.url)}
                  className="text-zinc-500 hover:text-white shrink-0 cursor-pointer"
                >
                  {copiedKey === ep.label ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* One-time Secret Banner */}
      {revealedSecret && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <KeyRound className="h-4 w-4" />
            <span>Copy your Client Secret now (it will not be shown again)</span>
          </div>
          <div className="font-mono text-xs text-zinc-300">
            client_id: <span className="text-white">{revealedSecret.clientId}</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-[#09090b] px-3 py-2 font-mono text-xs text-white">
            <span className="break-all">{revealedSecret.secret}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs shrink-0"
              onClick={() => copyText("new-secret", revealedSecret.secret)}
            >
              {copiedKey === "new-secret" ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start">
        {/* Register New App */}
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#FF5A1F]" />
              <h2 className="text-base font-semibold text-white">
                {lang === "ru" ? "Новое приложение" : "Register OAuth2 App"}
              </h2>
            </div>

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="app-name">Application name</Label>
                <Input
                  id="app-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My Cool App"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-desc">Description (optional)</Label>
                <Input
                  id="app-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description shown on consent screen"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-home">Homepage URL (optional)</Label>
                <Input
                  id="app-home"
                  value={homepageUrl}
                  onChange={(e) => setHomepageUrl(e.target.value)}
                  placeholder="https://example.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-redir">Redirect URIs (one per line)</Label>
                <Textarea
                  id="app-redir"
                  rows={3}
                  value={redirectUris}
                  onChange={(e) => setRedirectUris(e.target.value)}
                  placeholder={"https://example.com/api/auth/callback\nhttp://localhost:3000/callback"}
                  className="font-mono text-xs"
                  required
                />
              </div>

              <label
                htmlFor="dev-app-public"
                className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none pt-1"
              >
                <Checkbox
                  id="dev-app-public"
                  checked={isPublic}
                  onCheckedChange={(v) => setIsPublic(v === true)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-white">Public client (PKCE S256 only)</strong> — for SPAs,
                  CLI tools, and desktop apps (no client secret).
                </span>
              </label>

              {isAdmin && (
                <label
                  htmlFor="dev-app-first-party"
                  className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none"
                >
                  <Checkbox
                    id="dev-app-first-party"
                    checked={isFirstParty}
                    onCheckedChange={(v) => setIsFirstParty(v === true)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-white">First-party trusted (Admin)</strong> — skips consent screen.
                  </span>
                </label>
              )}

              {error && <p className="text-xs text-red-400">{error}</p>}

              <Button type="submit" variant="brand" disabled={busy} className="w-full">
                Create Application
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Registered Apps List */}
        <div className="space-y-3">
          {apps.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-xs text-zinc-500">
                No OAuth applications registered yet. Create one on the left to get a `client_id`.
              </CardContent>
            </Card>
          ) : (
            apps.map((app) => (
              <Card key={app.id}>
                <CardContent className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{app.name}</h3>
                        {app.is_first_party && (
                          <Badge variant="default" className="text-[10px] border-emerald-500/40 text-emerald-300">
                            First-Party
                          </Badge>
                        )}
                        <Badge variant="muted" className="text-[10px]">
                          {app.is_public ? "Public (PKCE)" : "Confidential"}
                        </Badge>
                      </div>
                      {app.description && (
                        <p className="text-xs text-zinc-400 mt-0.5">{app.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!app.is_public && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={async () => {
                            const res = await fetch(`/api/developer/apps/${app.id}/rotate-secret`, {
                              method: "POST",
                            });
                            const d = await res.json();
                            if (res.ok && d.clientSecret) {
                              setRevealedSecret({ clientId: app.client_id, secret: d.clientSecret });
                            }
                          }}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Rotate Secret</span>
                        </Button>
                      )}
                      {!app.is_first_party && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-zinc-500 hover:text-red-400"
                          onClick={async () => {
                            await fetch(`/api/developer/apps/${app.id}`, { method: "DELETE" });
                            await loadApps();
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#09090b] px-3 py-2 font-mono text-xs">
                    <span className="truncate">
                      <span className="text-zinc-500 mr-2">client_id:</span>
                      <span className="text-white">{app.client_id}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(`cid-${app.id}`, app.client_id)}
                      className="text-zinc-500 hover:text-white cursor-pointer"
                    >
                      {copiedKey === `cid-${app.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] text-zinc-500">Redirect URIs:</div>
                    <div className="space-y-1 font-mono text-[11px] text-zinc-300">
                      {app.redirect_uris.map((u) => (
                        <div key={u} className="truncate rounded bg-[#09090b] px-2.5 py-1 border border-white/[0.04]">
                          {u}
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
