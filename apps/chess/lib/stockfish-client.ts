export interface EngineLine {
  multipv: number;
  depth: number;
  cp?: number; // from side-to-move perspective
  mate?: number; // positive = side to move mates in N, negative = gets mated in N
  pv: string[]; // UCI moves
}

export interface PositionEval {
  fen: string;
  depth: number;
  lines: EngineLine[];
}

export class StockfishClient {
  private worker: Worker | null = null;
  private ready = false;
  private currentListener: ((line: string) => void) | null = null;

  async init(): Promise<void> {
    if (this.worker && this.ready) return;

    this.worker = new Worker("/stockfish/stockfish-19-lite-single.js");

    await new Promise<void>((resolve, reject) => {
      if (!this.worker) return reject(new Error("Worker failed to initialize"));

      const timeout = window.setTimeout(() => {
        reject(new Error("Stockfish initialization timed out"));
      }, 20000);

      this.worker.onerror = (err) => {
        window.clearTimeout(timeout);
        reject(new Error(err.message || "Stockfish worker error"));
      };

      this.worker.onmessage = (ev: MessageEvent) => {
        const line = typeof ev.data === "string" ? ev.data : String(ev.data || "");
        if (line.includes("uciok")) {
          this.worker?.postMessage("setoption name MultiPV value 2");
          this.worker?.postMessage("setoption name Hash value 32");
          this.worker?.postMessage("isready");
        } else if (line.includes("readyok")) {
          window.clearTimeout(timeout);
          this.ready = true;
          if (this.worker) {
            this.worker.onmessage = (e: MessageEvent) => {
              const msg = typeof e.data === "string" ? e.data : String(e.data || "");
              this.currentListener?.(msg);
            };
          }
          resolve();
        }
      };

      this.worker.postMessage("uci");
    });
  }

  async evaluatePosition(fen: string, depth = 13, multiPv = 2): Promise<PositionEval> {
    if (!this.worker || !this.ready) {
      await this.init();
    }

    return new Promise<PositionEval>((resolve, reject) => {
      const worker = this.worker;
      if (!worker) return reject(new Error("Engine not ready"));

      const bestByPv = new Map<number, EngineLine>();
      let maxDepth = 0;
      let done = false;

      const finish = () => {
        if (done) return;
        done = true;
        this.currentListener = null;
        const lines = Array.from(bestByPv.values()).sort((a, b) => a.multipv - b.multipv);
        resolve({ fen, depth: maxDepth || depth, lines });
      };

      const guard = window.setTimeout(() => {
        try {
          worker.postMessage("stop");
        } catch {
          // ignore
        }
        finish();
      }, 12000);

      this.currentListener = (line: string) => {
        if (line.startsWith("info ")) {
          const depthMatch = line.match(/\bdepth (\d+)/);
          const pvMatch = line.match(/\bpv (.+)$/);
          const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
          if (!depthMatch || !pvMatch || !scoreMatch) return;

          const d = Number(depthMatch[1]);
          const mpvMatch = line.match(/\bmultipv (\d+)/);
          const mpv = mpvMatch ? Number(mpvMatch[1]) : 1;
          const pv = pvMatch[1].trim().split(/\s+/).filter(Boolean);
          const val = Number(scoreMatch[2]);

          const entry: EngineLine = {
            multipv: mpv,
            depth: d,
            pv,
            ...(scoreMatch[1] === "cp" ? { cp: val } : { mate: val }),
          };

          const prev = bestByPv.get(mpv);
          if (!prev || d >= prev.depth) {
            bestByPv.set(mpv, entry);
          }
          if (d > maxDepth) maxDepth = d;
        } else if (line.startsWith("bestmove ")) {
          window.clearTimeout(guard);
          finish();
        }
      };

      worker.postMessage(`setoption name MultiPV value ${multiPv}`);
      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(`go depth ${depth}`);
    });
  }

  stop() {
    try {
      this.worker?.postMessage("stop");
    } catch {
      // ignore
    }
  }

  terminate() {
    this.currentListener = null;
    this.ready = false;
    try {
      this.worker?.terminate();
    } catch {
      // ignore
    }
    this.worker = null;
  }
}
