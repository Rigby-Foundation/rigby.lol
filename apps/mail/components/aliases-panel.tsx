"use client";

import * as React from "react";
import { Check, Copy, Plus, Power, Trash2 } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";

interface AliasItem {
  id: number;
  address: string;
  target_email: string;
  note: string;
  enabled: number;
  created_at: number;
}

export function AliasesPanel({
  externalEmail,
  domain,
}: {
  externalEmail: string | null;
  domain: string;
}) {
  const [aliases, setAliases] = React.useState<AliasItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [customLocal, setCustomLocal] = React.useState("");
  const [note, setNote] = React.useState("");
  const [err, setErr] = React.useState("");
  const [copiedId, setCopiedId] = React.useState<number | null>(null);

  const load = React.useCallback(async () => {
    if (!externalEmail) return;
    setLoading(true);
    try {
      const res = await fetch("/api/aliases", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setAliases(d.aliases || []);
      }
    } finally {
      setLoading(false);
    }
  }, [externalEmail]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const createAlias = async (mode: "words" | "hex" | "custom") => {
    setErr("");
    try {
      const res = await fetch("/api/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          localPart: mode === "custom" ? customLocal : undefined,
          note,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed to create alias");
      setCustomLocal("");
      setNote("");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create alias");
    }
  };

  const toggleAlias = async (a: AliasItem) => {
    await fetch(`/api/aliases/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !a.enabled }),
    });
    await load();
  };

  const deleteAlias = async (a: AliasItem) => {
    await fetch(`/api/aliases/${a.id}`, { method: "DELETE" });
    await load();
  };

  if (!externalEmail) {
    return (
      <div className="p-6 max-w-2xl">
        <Card>
          <CardContent className="p-6 space-y-2">
            <h2 className="text-base font-semibold text-white">Forwarding Aliases</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Add an external email address to your{" "}
              <a href="https://id.rigby.lol" className="text-[#FF5A1F] underline underline-offset-4">
                RigbyID profile
              </a>{" "}
              and sign in again to create disposable <code className="text-zinc-200">@{domain}</code> forwarding aliases.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-6 max-w-3xl space-y-6 overflow-y-auto h-full">
      <div>
        <h2 className="text-lg font-semibold text-white">Forwarding Aliases</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Disposable <code className="text-zinc-200">@{domain}</code> aliases forwarding to{" "}
          <code className="text-zinc-200">{externalEmail}</code>.
        </p>
      </div>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid sm:grid-cols-2 gap-2">
            <Input
              value={customLocal}
              onChange={(e) => setCustomLocal(e.target.value)}
              placeholder={`custom-name (optional, @${domain})`}
              className="bg-[#09090b] border-white/10 text-xs"
            />
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Label / website note (optional)"
              className="bg-[#09090b] border-white/10 text-xs"
            />
          </div>
          {err && <p className="text-xs text-red-400">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="brand" size="sm" onClick={() => createAlias("words")}>
              <Plus className="h-3.5 w-3.5" />
              <span>Random Words Alias</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => createAlias("hex")}>
              <Plus className="h-3.5 w-3.5" />
              <span>Random Hex</span>
            </Button>
            {customLocal.trim() && (
              <Button type="button" variant="outline" size="sm" onClick={() => createAlias("custom")}>
                <Plus className="h-3.5 w-3.5" />
                <span>Create {customLocal.trim()}@{domain}</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-2">
        {loading ? (
          <p className="text-xs font-mono text-zinc-500">Loading aliases...</p>
        ) : aliases.length === 0 ? (
          <p className="text-xs text-zinc-500">No forwarding aliases created yet.</p>
        ) : (
          aliases.map((a) => (
            <div
              key={a.id}
              className="rounded-lg border border-white/[0.08] bg-[#0c0c0f] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-xs ${a.enabled ? "text-white" : "text-zinc-500 line-through"}`}>
                    {a.address}
                  </span>
                  {a.note && (
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {a.note}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-mono text-zinc-500 mt-0.5">→ {a.target_email}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(a.address);
                    setCopiedId(a.id);
                    setTimeout(() => setCopiedId(null), 1500);
                  }}
                  className="p-1.5 rounded border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
                  title="Copy alias"
                >
                  {copiedId === a.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleAlias(a)}
                  className={`p-1.5 rounded border border-white/10 cursor-pointer ${
                    a.enabled ? "text-emerald-400 hover:text-amber-400" : "text-zinc-600 hover:text-emerald-400"
                  }`}
                  title={a.enabled ? "Disable" : "Enable"}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteAlias(a)}
                  className="p-1.5 rounded border border-white/10 text-zinc-500 hover:text-red-400 cursor-pointer"
                  title="Delete alias"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
