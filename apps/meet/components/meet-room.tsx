"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Hand,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Send,
  Users,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Input } from "@rigby/ui/components/input";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};

interface RemotePeer {
  peerId: string;
  name: string;
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  stream?: MediaStream;
}

interface ChatMessage {
  id: string;
  from: string;
  name: string;
  text: string;
  ts: number;
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function VideoTile({
  stream,
  name,
  isLocal,
  micMuted,
  camOff,
  screenSharing,
  handRaised,
  spotlight,
  onToggleSpotlight,
}: {
  stream?: MediaStream | null;
  name: string;
  isLocal?: boolean;
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  spotlight?: boolean;
  onToggleSpotlight?: () => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);

  React.useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      el.srcObject = stream;
    } else {
      el.srcObject = null;
    }
  }, [stream]);

  const hasLiveVideo =
    Boolean(stream) &&
    stream!.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) &&
    (!camOff || screenSharing);

  return (
    <div
      className={`relative rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden flex items-center justify-center group ${
        spotlight ? "min-h-[55vh]" : "aspect-video"
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`w-full h-full ${screenSharing ? "object-contain bg-black" : "object-cover"} ${
          isLocal && !screenSharing ? "-scale-x-100" : ""
        } ${hasLiveVideo ? "opacity-100" : "opacity-0 absolute"}`}
      />

      {!hasLiveVideo && (
        <div className="flex flex-col items-center justify-center gap-2 p-6">
          <div className="h-16 w-16 rounded-full bg-[#FF5A1F]/15 border border-[#FF5A1F]/30 flex items-center justify-center text-lg font-semibold text-[#FF5A1F]">
            {initialsOf(name)}
          </div>
          <span className="text-xs text-zinc-500">Camera off</span>
        </div>
      )}

      {/* Top badges */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        {handRaised && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[11px] text-amber-300">
            <Hand className="h-3 w-3" />
            <span>Hand</span>
          </span>
        )}
        {screenSharing && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 border border-sky-400/40 px-2 py-0.5 text-[11px] text-sky-300">
            <MonitorUp className="h-3 w-3" />
            <span>Screen</span>
          </span>
        )}
        {onToggleSpotlight && (
          <button
            type="button"
            onClick={onToggleSpotlight}
            className="opacity-0 group-hover:opacity-100 rounded-md bg-black/60 hover:bg-black/80 p-1.5 text-zinc-200 transition-opacity cursor-pointer"
            title={spotlight ? "Exit spotlight" : "Spotlight"}
          >
            {spotlight ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Bottom name bar */}
      <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-lg bg-black/65 backdrop-blur-sm border border-white/10 px-2.5 py-1 text-xs text-white">
        {micMuted ? (
          <MicOff className="h-3.5 w-3.5 text-red-400" />
        ) : (
          <Mic className="h-3.5 w-3.5 text-emerald-400" />
        )}
        <span className="font-medium truncate max-w-[160px]">
          {name}
          {isLocal ? " (You)" : ""}
        </span>
      </div>
    </div>
  );
}

export function MeetRoom({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [phase, setPhase] = React.useState<"lobby" | "in-call">("lobby");
  const [displayName, setDisplayName] = React.useState("Guest");
  const [micMuted, setMicMuted] = React.useState(false);
  const [camOff, setCamOff] = React.useState(false);
  const [screenSharing, setScreenSharing] = React.useState(false);
  const [handRaised, setHandRaised] = React.useState(false);
  const [mediaNotice, setMediaNotice] = React.useState("");

  const [localStream, setLocalStream] = React.useState<MediaStream | null>(null);
  const [peers, setPeers] = React.useState<Record<string, RemotePeer>>({});
  const [chatOpen, setChatOpen] = React.useState(false);
  const [chatInput, setChatInput] = React.useState("");
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = React.useState(0);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [spotlightId, setSpotlightId] = React.useState<string | null>(null);

  const localStreamRef = React.useRef<MediaStream | null>(null);
  const screenStreamRef = React.useRef<MediaStream | null>(null);
  const camTrackRef = React.useRef<MediaStreamTrack | null>(null);
  const pcsRef = React.useRef<Map<string, RTCPeerConnection>>(new Map());
  const wsRef = React.useRef<WebSocket | null>(null);
  const chatOpenRef = React.useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  // Pull RigbyID user name if signed in
  React.useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user?.name) setDisplayName(d.user.name);
      })
      .catch(() => {});
  }, []);

  // Acquire local media preview on lobby load (gracefully falls back to audio-only or listen-only!)
  React.useEffect(() => {
    let active = true;
    const initMedia = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice("Camera/microphone unavailable in this browser context. You can still join in listen-only mode.");
        setMicMuted(true);
        setCamOff(true);
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (!active) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        camTrackRef.current = s.getVideoTracks()[0] || null;
        localStreamRef.current = s;
        setLocalStream(s);
      } catch {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!active) {
            audioOnly.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          setCamOff(true);
          setMediaNotice("No camera detected — joined with microphone only.");
        } catch {
          setMicMuted(true);
          setCamOff(true);
          setMediaNotice("No camera/mic permission — you can join in listen-only mode and share screen anytime.");
        }
      }
    };
    void initMedia();

    return () => {
      active = false;
      wsRef.current?.close();
      for (const pc of pcsRef.current.values()) pc.close();
      pcsRef.current.clear();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const sendSignal = React.useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const createPeerConnection = React.useCallback(
    (remotePeerId: string) => {
      const existing = pcsRef.current.get(remotePeerId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcsRef.current.set(remotePeerId, pc);

      // Attach local tracks (or recvonly transceivers so listen-only peers still receive!)
      const stream = localStreamRef.current;
      const addedKinds = new Set<string>();
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
          addedKinds.add(track.kind);
        }
      }
      if (!addedKinds.has("audio")) pc.addTransceiver("audio", { direction: "recvonly" });
      if (!addedKinds.has("video")) pc.addTransceiver("video", { direction: "recvonly" });

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal({ type: "ice", to: remotePeerId, candidate: ev.candidate });
        }
      };

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
        setPeers((prev) => {
          const cur = prev[remotePeerId];
          if (!cur) return prev;
          return {
            ...prev,
            [remotePeerId]: { ...cur, stream: remoteStream },
          };
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          pcsRef.current.delete(remotePeerId);
        }
      };

      return pc;
    },
    [sendSignal]
  );

  const joinRoom = () => {
    setPhase("in-call");
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsHost =
      window.location.port === "3008"
        ? `${window.location.hostname}:8096`
        : window.location.host;
    const qs = new URLSearchParams({
      room: roomId,
      name: displayName.trim() || "Guest",
      muted: micMuted ? "1" : "0",
      camOff: camOff ? "1" : "0",
    });
    const ws = new WebSocket(`${proto}//${wsHost}/ws/meet?${qs.toString()}`);
    wsRef.current = ws;

    ws.onmessage = async (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }

      if (msg.type === "welcome" && Array.isArray(msg.peers)) {
        const initial: Record<string, RemotePeer> = {};
        for (const p of msg.peers as RemotePeer[]) {
          initial[p.peerId] = p;
        }
        setPeers(initial);

        // Newcomer sends WebRTC offers to all existing peers
        for (const p of msg.peers as RemotePeer[]) {
          const pc = createPeerConnection(p.peerId);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({ type: "offer", to: p.peerId, sdp: offer });
        }
      } else if (msg.type === "peer-joined" && msg.peer) {
        const p = msg.peer as RemotePeer;
        setPeers((prev) => ({ ...prev, [p.peerId]: p }));
      } else if (msg.type === "offer" && typeof msg.from === "string" && msg.sdp) {
        const pc = createPeerConnection(msg.from);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({ type: "answer", to: msg.from, sdp: answer });
      } else if (msg.type === "answer" && typeof msg.from === "string" && msg.sdp) {
        const pc = pcsRef.current.get(msg.from);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
        }
      } else if (msg.type === "ice" && typeof msg.from === "string" && msg.candidate) {
        const pc = pcsRef.current.get(msg.from);
        if (pc) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
          } catch {
            // ignore stale candidate
          }
        }
      } else if (msg.type === "peer-state" && typeof msg.peerId === "string") {
        setPeers((prev) => {
          const cur = prev[msg.peerId as string];
          if (!cur) return prev;
          return {
            ...prev,
            [msg.peerId as string]: {
              ...cur,
              micMuted: Boolean(msg.micMuted),
              camOff: Boolean(msg.camOff),
              screenSharing: Boolean(msg.screenSharing),
              handRaised: Boolean(msg.handRaised),
            },
          };
        });
      } else if (msg.type === "peer-left" && typeof msg.peerId === "string") {
        const pc = pcsRef.current.get(msg.peerId);
        if (pc) {
          pc.close();
          pcsRef.current.delete(msg.peerId);
        }
        setPeers((prev) => {
          const copy = { ...prev };
          delete copy[msg.peerId as string];
          return copy;
        });
      } else if (msg.type === "chat") {
        const m: ChatMessage = {
          id: String(msg.id || Date.now()),
          from: String(msg.from || ""),
          name: String(msg.name || "Guest"),
          text: String(msg.text || ""),
          ts: Number(msg.ts || Date.now()),
        };
        setMessages((prev) => [...prev.slice(-100), m]);
        if (!chatOpenRef.current) setUnreadChat((u) => u + 1);
      }
    };
  };

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    if (phase === "in-call") sendSignal({ type: "state", micMuted: next });
  };

  const toggleCam = () => {
    const next = !camOff;
    setCamOff(next);
    if (!screenSharing) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    if (phase === "in-call") sendSignal({ type: "state", camOff: next });
  };

  const stopScreenShare = React.useCallback(async () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setScreenSharing(false);

    const camTrack = camTrackRef.current;
    if (camTrack && localStreamRef.current) {
      for (const t of localStreamRef.current.getVideoTracks()) {
        localStreamRef.current.removeTrack(t);
      }
      localStreamRef.current.addTrack(camTrack);
      camTrack.enabled = !camOff;
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    }

    for (const pc of pcsRef.current.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(camTrack || null).catch(() => {});
      }
    }
    sendSignal({ type: "state", screenSharing: false, camOff });
  }, [camOff, sendSignal]);

  const toggleScreenShare = async () => {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
      const screenTrack = screen.getVideoTracks()[0];
      if (!screenTrack) return;
      screenStreamRef.current = screen;
      screenTrack.onended = () => {
        void stopScreenShare();
      };

      const nextStream = new MediaStream([
        ...(localStreamRef.current?.getAudioTracks() || []),
        screenTrack,
      ]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setScreenSharing(true);

      for (const [pid, pc] of pcsRef.current.entries()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === "video");
        if (sender) {
          await sender.replaceTrack(screenTrack).catch(() => {});
        } else {
          pc.addTrack(screenTrack, nextStream);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({ type: "offer", to: pid, sdp: offer });
        }
      }
      sendSignal({ type: "state", screenSharing: true });
    } catch {
      // user cancelled picker
    }
  };

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    sendSignal({ type: "state", handRaised: next });
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = chatInput.trim();
    if (!txt) return;
    sendSignal({ type: "chat", text: txt });
    setChatInput("");
  };

  const copyInvite = () => {
    navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      })
      .catch(() => {});
  };

  const leaveCall = () => {
    wsRef.current?.close();
    for (const pc of pcsRef.current.values()) pc.close();
    pcsRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    router.push("/");
  };

  // --- PRE-JOIN LOBBY ---
  if (phase === "lobby") {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b border-white/[0.08] h-14 px-4 sm:px-6 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Meet</span>
          </Link>
          <span className="font-mono text-xs text-zinc-500">room: {roomId}</span>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-3xl w-full grid md:grid-cols-2 gap-6 items-center">
            <div className="space-y-3">
              <VideoTile
                stream={localStream}
                name={displayName || "Guest"}
                isLocal
                micMuted={micMuted}
                camOff={camOff}
                screenSharing={false}
                handRaised={false}
              />
              <div className="flex items-center justify-center gap-2">
                <Button
                  type="button"
                  variant={micMuted ? "destructive" : "outline"}
                  size="sm"
                  onClick={toggleMic}
                >
                  {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  <span>{micMuted ? "Mic Off" : "Mic On"}</span>
                </Button>
                <Button
                  type="button"
                  variant={camOff ? "destructive" : "outline"}
                  size="sm"
                  onClick={toggleCam}
                >
                  {camOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  <span>{camOff ? "Cam Off" : "Cam On"}</span>
                </Button>
              </div>
              {mediaNotice && (
                <p className="text-[11px] text-zinc-500 text-center leading-relaxed">{mediaNotice}</p>
              )}
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-6 space-y-5">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#FF5A1F]">
                  <Lock className="h-3 w-3" />
                  <span>Direct P2P WebRTC</span>
                </div>
                <h1 className="text-xl font-semibold text-white">Ready to join?</h1>
                <p className="font-mono text-xs text-zinc-500">/r/{roomId}</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-zinc-400">Your display name</label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Guest"
                  maxLength={32}
                  className="bg-[#09090b] border-white/15"
                />
              </div>

              <div className="flex flex-col gap-2">
                <Button type="button" variant="brand" size="lg" onClick={joinRoom}>
                  <Video className="h-4 w-4" />
                  <span>Join Room Now</span>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={copyInvite}>
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? "Invite Link Copied" : "Copy Invite Link"}</span>
                </Button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- IN-CALL STAGE ---
  const peerList = Object.values(peers);
  const totalTiles = 1 + peerList.length;
  const gridCols =
    totalTiles === 1
      ? "grid-cols-1 max-w-4xl mx-auto"
      : totalTiles === 2
        ? "grid-cols-1 md:grid-cols-2"
        : totalTiles <= 4
          ? "grid-cols-1 sm:grid-cols-2"
          : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="min-h-screen flex flex-col bg-[#09090b]">
      {/* Call Header */}
      <header className="border-b border-white/[0.08] h-13 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <RigbyLogo className="h-4 w-auto shrink-0" />
          <span className="text-zinc-700">/</span>
          <span className="font-mono text-xs text-zinc-200 truncate">{roomId}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 font-mono text-[10px] text-emerald-400 shrink-0">
            <Lock className="h-2.5 w-2.5" />
            P2P
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400">
            <Users className="h-3.5 w-3.5" />
            {totalTiles}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={copyInvite}>
            {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{copiedLink ? "Copied" : "Invite"}</span>
          </Button>
        </div>
      </header>

      {/* Main Stage + Optional Chat Drawer */}
      <div className="flex-1 flex overflow-hidden">
        <main className="flex-1 p-3 sm:p-5 overflow-y-auto flex flex-col justify-center">
          {spotlightId ? (
            <div className="space-y-3 max-w-6xl mx-auto w-full">
              {spotlightId === "local" ? (
                <VideoTile
                  stream={localStream}
                  name={displayName}
                  isLocal
                  micMuted={micMuted}
                  camOff={camOff}
                  screenSharing={screenSharing}
                  handRaised={handRaised}
                  spotlight
                  onToggleSpotlight={() => setSpotlightId(null)}
                />
              ) : (
                peers[spotlightId] && (
                  <VideoTile
                    stream={peers[spotlightId].stream}
                    name={peers[spotlightId].name}
                    micMuted={peers[spotlightId].micMuted}
                    camOff={peers[spotlightId].camOff}
                    screenSharing={peers[spotlightId].screenSharing}
                    handRaised={peers[spotlightId].handRaised}
                    spotlight
                    onToggleSpotlight={() => setSpotlightId(null)}
                  />
                )
              )}
            </div>
          ) : (
            <div className={`grid ${gridCols} gap-3 sm:gap-4 w-full`}>
              <VideoTile
                stream={localStream}
                name={displayName}
                isLocal
                micMuted={micMuted}
                camOff={camOff}
                screenSharing={screenSharing}
                handRaised={handRaised}
                onToggleSpotlight={() => setSpotlightId("local")}
              />
              {peerList.map((p) => (
                <VideoTile
                  key={p.peerId}
                  stream={p.stream}
                  name={p.name}
                  micMuted={p.micMuted}
                  camOff={p.camOff}
                  screenSharing={p.screenSharing}
                  handRaised={p.handRaised}
                  onToggleSpotlight={() => setSpotlightId(p.peerId)}
                />
              ))}
            </div>
          )}

          {totalTiles === 1 && (
            <p className="text-center text-xs text-zinc-500 mt-4">
              You&apos;re the first one here — click <strong className="text-zinc-300">Invite</strong> above and send the link to bring people in.
            </p>
          )}
        </main>

        {/* Live Room Chat Drawer */}
        {chatOpen && (
          <aside className="w-80 border-l border-white/[0.08] bg-[#0c0c0f] flex flex-col shrink-0">
            <div className="h-11 px-3.5 border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Room Chat</span>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {messages.length === 0 ? (
                <p className="text-xs text-zinc-600 text-center py-8">
                  Messages are ephemeral and never saved to disk.
                </p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="space-y-0.5">
                    <div className="flex items-baseline justify-between text-[11px]">
                      <span className="font-semibold text-zinc-300">{m.name}</span>
                      <span className="font-mono text-zinc-600">
                        {new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 break-words leading-relaxed">{m.text}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendChat} className="p-2.5 border-t border-white/[0.06] flex gap-1.5">
              <Input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message..."
                className="h-9 text-xs bg-[#09090b] border-white/10"
              />
              <Button type="submit" variant="brand" size="sm" className="h-9 px-3">
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </aside>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <footer className="border-t border-white/[0.08] bg-[#0c0c0f]/95 backdrop-blur px-4 py-3 flex items-center justify-center gap-2 sm:gap-3 shrink-0">
        <Button
          type="button"
          variant={micMuted ? "destructive" : "outline"}
          size="sm"
          onClick={toggleMic}
          className="h-10 px-3.5"
          title="Toggle Microphone"
        >
          {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          <span className="hidden sm:inline">{micMuted ? "Unmute" : "Mute"}</span>
        </Button>

        <Button
          type="button"
          variant={camOff ? "destructive" : "outline"}
          size="sm"
          onClick={toggleCam}
          className="h-10 px-3.5"
          title="Toggle Camera"
        >
          {camOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
          <span className="hidden sm:inline">{camOff ? "Start Video" : "Stop Video"}</span>
        </Button>

        <Button
          type="button"
          variant={screenSharing ? "brand" : "outline"}
          size="sm"
          onClick={toggleScreenShare}
          className="h-10 px-3.5"
          title="Share Screen"
        >
          {screenSharing ? <MonitorOff className="h-4 w-4" /> : <MonitorUp className="h-4 w-4" />}
          <span className="hidden sm:inline">{screenSharing ? "Stop Share" : "Share Screen"}</span>
        </Button>

        <Button
          type="button"
          variant={handRaised ? "brand" : "outline"}
          size="sm"
          onClick={toggleHand}
          className="h-10 px-3"
          title="Raise Hand"
        >
          <Hand className="h-4 w-4" />
        </Button>

        <Button
          type="button"
          variant={chatOpen ? "secondary" : "outline"}
          size="sm"
          onClick={() => {
            setChatOpen((o) => !o);
            setUnreadChat(0);
          }}
          className="h-10 px-3 relative"
          title="Toggle Chat"
        >
          <MessageSquare className="h-4 w-4" />
          {unreadChat > 0 && !chatOpen && (
            <span className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full bg-[#FF5A1F] text-[10px] font-mono text-white flex items-center justify-center px-1">
              {unreadChat}
            </span>
          )}
        </Button>

        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={leaveCall}
          className="h-10 px-4"
          title="Leave Room"
        >
          <PhoneOff className="h-4 w-4" />
          <span className="hidden sm:inline">Leave</span>
        </Button>
      </footer>
    </div>
  );
}
