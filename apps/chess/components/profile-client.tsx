"use client";

import * as React from "react";
import Link from "next/link";
import {
  Fingerprint,
  Flame,
  Plus,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { useChessPlatform } from "./platform-shell";

interface ProfileData {
  profile: {
    id: string;
    username: string;
    role: string;
    fairplay_status: string;
    fairplay_score: number;
    bullet_rating: number;
    blitz_rating: number;
    rapid_rating: number;
    classical_rating: number;
    puzzle_rating: number;
    puzzle_rush_best: number;
    created_at: string;
  };
  stats: { wins: number; losses: number; draws: number; total: number };
  games: {
    id: string;
    mode: string;
    category: string;
    time_control: string;
    result: string;
    termination: string;
    white_name: string;
    black_name: string;
    white_rating_delta: number;
    black_rating_delta: number;
    white_accuracy: number | null;
    black_accuracy: number | null;
    created_at: string;
  }[];
  refunds: { game_id: string; category: string; delta: number; created_at: string }[];
}

export function ProfileClient({ username }: { username: string }) {
  const { user, passkeys, refreshAuth, registerPasskeyOnDevice } = useChessPlatform();
  const [data, setData] = React.useState<ProfileData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [deviceName, setDeviceName] = React.useState("");
  const [pkMsg, setPkMsg] = React.useState("");
  const [pkBusy, setPkBusy] = React.useState(false);

  React.useEffect(() => {
    fetch(`/api/profile/${encodeURIComponent(username)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [username]);

  if (loading) {
    return <div className="py-16 text-center font-mono text-xs text-zinc-500">Loading profile...</div>;
  }

  if (!data) {
    return (
      <Card className="max-w-md mx-auto">
        <CardContent className="py-8 text-center space-y-3">
          <div className="text-base font-semibold text-white">Player not found</div>
          <Button asChild variant="outline" size="sm">
            <Link href="/">Back to Lobby</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const isMe = Boolean(user && user.id === data.profile.id);

  const handleAddPasskey = async () => {
    setPkMsg("");
    setPkBusy(true);
    const res = await registerPasskeyOnDevice(deviceName.trim() || undefined);
    setPkBusy(false);
    if (res.ok) {
      setDeviceName("");
      setPkMsg("Passkey registered on this device!");
    } else {
      setPkMsg(res.error || "Could not register passkey.");
    }
  };

  const handleDeletePasskey = async (id: string) => {
    await fetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshAuth();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-semibold text-white">
              {data.profile.username}
            </h1>
            {data.profile.fairplay_status === "banned" ? (
              <Badge variant="default" className="border-red-500/40 bg-red-500/15 text-red-300">
                <ShieldAlert className="h-3 w-3 mr-1" /> FairPlay Violation
              </Badge>
            ) : (
              <Badge variant="success">
                <ShieldCheck className="h-3 w-3 mr-1" /> FairPlay Clean
              </Badge>
            )}
            {data.profile.role === "admin" && <Badge variant="default">Admin</Badge>}
          </div>
          <p className="font-mono text-xs text-zinc-500">
            Joined {new Date(data.profile.created_at).toLocaleDateString()} · {data.stats.wins}W /{" "}
            {data.stats.draws}D / {data.stats.losses}L
          </p>
        </div>
      </div>

      {/* Rating Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
        {[
          { label: "Bullet", val: Math.round(data.profile.bullet_rating) },
          { label: "Blitz", val: Math.round(data.profile.blitz_rating) },
          { label: "Rapid", val: Math.round(data.profile.rapid_rating) },
          { label: "Classical", val: Math.round(data.profile.classical_rating) },
          { label: "Puzzles", val: Math.round(data.profile.puzzle_rating) },
          { label: "Rush Best", val: data.profile.puzzle_rush_best, rush: true },
        ].map((r) => (
          <div key={r.label} className="bg-[#0c0c0f] p-4">
            <div className="text-[11px] text-zinc-500 flex items-center gap-1">
              {r.rush && <Flame className="h-3 w-3 text-[#FF5A1F]" />}
              <span>{r.label}</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-white">{r.val}</div>
          </div>
        ))}
      </div>

      {/* Passkeys Manager (own profile only) */}
      {isMe && (
        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Fingerprint className="h-4 w-4 text-[#FF5A1F]" />
                <h2 className="text-sm font-semibold text-white">Passkeys (WebAuthn)</h2>
              </div>
              <span className="font-mono text-xs text-zinc-500">{passkeys.length} registered</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Input
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Device label (e.g. MacBook Touch ID)"
                className="max-w-xs h-9 text-xs"
              />
              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={pkBusy}
                onClick={handleAddPasskey}
                className="h-9"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Passkey</span>
              </Button>
            </div>
            {pkMsg && <p className="text-xs text-zinc-300">{pkMsg}</p>}

            {passkeys.length > 0 && (
              <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
                {passkeys.map((pk) => (
                  <div key={pk.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="text-xs font-medium text-white">{pk.device_name}</div>
                      <div className="font-mono text-[10px] text-zinc-500">
                        Added {new Date(pk.created_at).toLocaleDateString()}
                        {pk.last_used_at
                          ? ` · Last used ${new Date(pk.last_used_at).toLocaleDateString()}`
                          : ""}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDeletePasskey(pk.id)}
                      className="h-7 w-7 text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Elo Refunds Log */}
      {data.refunds.length > 0 && (
        <Card>
          <CardContent className="space-y-2">
            <h2 className="text-sm font-semibold text-white">FairPlay Rating Refunds</h2>
            <div className="space-y-1.5 text-xs text-zinc-400">
              {data.refunds.map((rf, i) => (
                <div key={i} className="flex items-center justify-between">
                  <span>
                    Refunded in <span className="capitalize text-white">{rf.category}</span> after
                    opponent FairPlay flag
                  </span>
                  <span className="font-mono text-emerald-400">+{rf.delta.toFixed(1)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Game Archive */}
      <Card>
        <CardContent className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Game Archive</h2>
          {data.games.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4">No games played yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
              {data.games.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-white truncate">
                      {g.white_name} vs {g.black_name}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500">
                      {g.time_control} · {g.termination} · {g.result}
                      {g.white_accuracy ? ` · Acc ${g.white_accuracy.toFixed(0)}% / ${g.black_accuracy?.toFixed(0) ?? "-"}%` : ""}
                    </div>
                  </div>
                  <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                    <Link href={`/review/${g.id}`}>
                      <SearchCheck className="h-3.5 w-3.5" />
                      <span>Review</span>
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
