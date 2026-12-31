"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Lock,
  LogOut,
  MonitorUp,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";

const WORDS_A = ["amber", "atlas", "cedar", "cobalt", "delta", "ember", "falcon", "granite", "kestrel", "lunar", "nova", "onyx", "pulse", "quartz", "raven", "solar", "titan", "vector"];
const WORDS_B = ["bridge", "canyon", "cipher", "comet", "crest", "forge", "harbor", "horizon", "nexus", "orbit", "peak", "prism", "relay", "ridge", "signal", "spark", "tower", "vault"];

function randomRoomSlug(): string {
  const arr = new Uint32Array(3);
  crypto.getRandomValues(arr);
  const a = WORDS_A[arr[0] % WORDS_A.length];
  const b = WORDS_B[arr[1] % WORDS_B.length];
  const n = (arr[2] % 900) + 100;
  return `${a}-${b}-${n}`;
}

interface AuthUser {
  username: string;
  name: string;
}

export function MeetHome() {
  const router = useRouter();
  const [joinCode, setJoinCode] = React.useState("");
  const [user, setUser] = React.useState<AuthUser | null>(null);

  React.useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user) setUser(d.user);
      })
      .catch(() => {});
  }, []);

  const startInstantRoom = () => {
    router.push(`/r/${randomRoomSlug()}`);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode
      .trim()
      .replace(/^https?:\/\/[^/]+\/r\//i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .toLowerCase();
    if (cleaned.length >= 3) {
      router.push(`/r/${cleaned}`);
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-white/[0.08] bg-[#09090b]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Meet</span>
          </Link>

          <div className="flex items-center gap-2">
            <a
              href="https://rigby.lol"
              className="text-xs text-zinc-400 hover:text-white px-2.5 py-1.5 transition-colors hidden sm:inline"
            >
              rigby.lol
            </a>
            {user ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0c0c0f] px-2.5 py-1 text-xs">
                <span className="text-zinc-200 font-medium">{user.name}</span>
                <button
                  type="button"
                  onClick={logout}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Button asChild variant="outline" size="sm">
                <a href="/api/auth/rigby/start">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                  <span>RigbyID</span>
                </a>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-14 space-y-12">
        <section className="max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#FF5A1F]/30 bg-[#FF5A1F]/10 px-3 py-1 font-mono text-[11px] text-[#FF5A1F]">
            <Lock className="h-3 w-3" />
            <span>Peer-to-Peer WebRTC · DTLS-SRTP Encrypted · Zero Recording</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]">
            Instant voice, video &amp; screen share rooms.
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Spin up a private room link in one click — no downloads, no time limits, no accounts
            required. Media streams directly peer-to-peer between participants.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Button type="button" variant="brand" size="lg" onClick={startInstantRoom}>
              <Video className="h-4 w-4" />
              <span>New Instant Room</span>
            </Button>

            <form onSubmit={handleJoin} className="flex gap-2 flex-1 max-w-sm">
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Enter room code or link..."
                className="h-11 bg-[#0c0c0f] border-white/15"
              />
              <Button type="submit" variant="outline" size="lg" disabled={joinCode.trim().length < 3}>
                <span>Join</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </section>

        <section className="grid sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-5 space-y-2">
              <Lock className="h-4 w-4 text-[#FF5A1F]" />
              <h2 className="text-sm font-semibold text-white">Direct P2P Media</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Audio and video travel directly between browsers via encrypted WebRTC — our signaling server never sees or stores media.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5 space-y-2">
              <MonitorUp className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-white">Live Screen Sharing</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Switch seamlessly between camera and screen share mid-call with spotlight fullscreen view.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5 space-y-2">
              <Users className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">Group Rooms &amp; Chat</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Supports up to 12 peers in a room with live raise-hand indicators, room chat, and optional RigbyID identity.
              </p>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
