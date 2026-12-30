"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  Eye,
  Flag,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";

interface FairPlayOverview {
  isAdmin: boolean;
  stats: { total_games: string; flagged_users: string; refunded_count: string };
  suspiciousGames: {
    id: string;
    category: string;
    time_control: string;
    result: string;
    white_id: string | null;
    black_id: string | null;
    white_name: string;
    black_name: string;
    white_accuracy: number | null;
    black_accuracy: number | null;
    white_fairplay_score: number;
    black_fairplay_score: number;
    fairplay_notes_json: {
      white?: { flags: string[]; timingCv: number | null; totalTabBlurs: number };
      black?: { flags: string[]; timingCv: number | null; totalTabBlurs: number };
    };
  }[];
  reports: {
    id: number;
    game_id: string | null;
    reason: string;
    status: string;
    resolution_note: string | null;
    reported_username: string | null;
    reported_user_id: string | null;
    fairplay_status: string | null;
    created_at: string;
  }[];
}

export function FairPlayClient() {
  const [data, setData] = React.useState<FairPlayOverview | null>(null);
  const [reportUser, setReportUser] = React.useState("");
  const [reportGame, setReportGame] = React.useState("");
  const [reportReason, setReportReason] = React.useState("");
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    const res = await fetch("/api/fairplay", { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/fairplay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "report",
        reportedUsername: reportUser,
        gameId: reportGame || undefined,
        reason: reportReason || "Suspected engine use",
      }),
    });
    if (res.ok) {
      setReportUser("");
      setReportGame("");
      setReportReason("");
      setMsg("FairPlay report queued for telemetry analysis.");
      load();
    }
  };

  const moderateUser = async (userId: string, action: "ban_and_refund" | "clear") => {
    const res = await fetch("/api/fairplay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, userId }),
    });
    const out = await res.json();
    if (res.ok) {
      setMsg(
        action === "ban_and_refund"
          ? `Account flagged. ${out.refundedPlayers || 0} rating refund(s) issued automatically.`
          : "Account cleared."
      );
      load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          Rigby FairPlay
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Multi-signal anti-cheat combining metronome timing variance, trivial-vs-complex move
          cadence, tab-focus correlation, and Stockfish accuracy vs rating band — with automatic
          Glicko-2 rating refunds for affected opponents.
        </p>
      </div>

      {/* Signal Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="bg-[#0c0c0f] p-5">
          <Activity className="h-4 w-4 text-[#FF5A1F] mb-2.5" />
          <div className="text-sm font-semibold text-white">Metronome Timing Analysis</div>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            Flags abnormally flat move cadence (low Coefficient of Variation) and equal think time
            spent on forced recaptures vs complex positions.
          </p>
        </div>
        <div className="bg-[#0c0c0f] p-5">
          <Eye className="h-4 w-4 text-[#FF5A1F] mb-2.5" />
          <div className="text-sm font-semibold text-white">Focus & Tab Telemetry</div>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            Records window blur and tab-switch durations correlated against move timestamps during
            live rated games.
          </p>
        </div>
        <div className="bg-[#0c0c0f] p-5">
          <ShieldCheck className="h-4 w-4 text-emerald-400 mb-2.5" />
          <div className="text-sm font-semibold text-white">Automatic Elo Refunds</div>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            When an account is confirmed for engine assistance, lost Glicko-2 points are refunded to
            recent opponents automatically.
          </p>
        </div>
      </div>

      {/* Stats */}
      {data && (
        <div className="grid grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="bg-[#0c0c0f] p-4">
            <div className="text-xs text-zinc-500">Analyzed Games</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white">
              {data.stats.total_games}
            </div>
          </div>
          <div className="bg-[#0c0c0f] p-4">
            <div className="text-xs text-zinc-500">Flagged Accounts</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white">
              {data.stats.flagged_users}
            </div>
          </div>
          <div className="bg-[#0c0c0f] p-4">
            <div className="text-xs text-zinc-500">Elo Refunds Issued</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white">
              {data.stats.refunded_count}
            </div>
          </div>
        </div>
      )}

      {/* Report Form */}
      <Card>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Flag className="h-4 w-4 text-zinc-400" />
            <span>Submit a FairPlay Report</span>
          </div>
          <form onSubmit={submitReport} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fp-user">Username</Label>
              <Input
                id="fp-user"
                required
                value={reportUser}
                onChange={(e) => setReportUser(e.target.value)}
                placeholder="Player username"
                className="h-9 text-xs"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fp-game">Game ID (optional)</Label>
              <Input
                id="fp-game"
                value={reportGame}
                onChange={(e) => setReportGame(e.target.value)}
                placeholder="e.g. aB3x9K2p"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fp-reason">Reason</Label>
              <Input
                id="fp-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Metronome timing / engine moves"
                className="h-9 text-xs"
              />
            </div>
            <div className="sm:col-span-3 flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{msg}</span>
              <Button type="submit" variant="brand" size="sm">
                Submit Report
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Suspicious Telemetry Queue */}
      {data && (
        <Card>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Flagged Telemetry & Review Queue
              </h2>
              {data.isAdmin && <Badge variant="default">Admin Moderation Active</Badge>}
            </div>

            {data.suspiciousGames.length === 0 && data.reports.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4">
                No suspicious telemetry or open FairPlay reports right now.
              </p>
            ) : (
              <div className="space-y-3">
                {data.suspiciousGames.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-lg border border-white/[0.08] bg-[#09090b] p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs sm:text-sm font-medium text-white">
                        {g.white_name} ({Math.round(g.white_fairplay_score)}/100) vs {g.black_name} (
                        {Math.round(g.black_fairplay_score)}/100)
                      </div>
                      <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                        <Link href={`/review/${g.id}`}>
                          <SearchCheck className="h-3.5 w-3.5" />
                          <span>Inspect Game</span>
                        </Link>
                      </Button>
                    </div>
                    <div className="text-xs text-zinc-400 space-y-0.5">
                      {g.fairplay_notes_json?.white?.flags?.map((fl, i) => (
                        <div key={`w-${i}`}>White: {fl}</div>
                      ))}
                      {g.fairplay_notes_json?.black?.flags?.map((fl, i) => (
                        <div key={`b-${i}`}>Black: {fl}</div>
                      ))}
                    </div>
                  </div>
                ))}

                {data.reports.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#09090b] p-3.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-white flex items-center gap-2">
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                        <span>{r.reported_username || "Unknown player"}</span>
                        <Badge variant="muted" className="text-[10px]">
                          {r.status}
                        </Badge>
                      </div>
                      <div className="text-zinc-400">
                        {r.reason}
                        {r.resolution_note ? ` · ${r.resolution_note}` : ""}
                      </div>
                    </div>

                    {data.isAdmin && r.reported_user_id && r.status === "open" && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => moderateUser(r.reported_user_id!, "ban_and_refund")}
                          className="h-7 text-xs"
                        >
                          Flag & Refund Elo
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => moderateUser(r.reported_user_id!, "clear")}
                          className="h-7 text-xs"
                        >
                          Clear
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
