import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, "..");
const outDir = join(appRoot, "public", "stockfish");
mkdirSync(outDir, { recursive: true });

const candidateRoots = [
  resolve(appRoot, "../../node_modules/stockfish/bin"),
  resolve(appRoot, "node_modules/stockfish/bin"),
];

const binDir = candidateRoots.find((d) => existsSync(d));
if (!binDir) {
  throw new Error("Could not locate stockfish/bin in node_modules");
}

for (const file of ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"]) {
  const src = join(binDir, file);
  const dst = join(outDir, file);
  if (!existsSync(src)) {
    throw new Error(`Missing Stockfish asset: ${src}`);
  }
  copyFileSync(src, dst);
}

console.log("Copied Stockfish 19 lite-single assets to public/stockfish/");
