// True Glicko-2 rating calculation (Mark Glickman's paper)
const SCALE = 173.7178;
const TAU = 0.5;
const EPSILON = 0.000001;

export interface GlickoPlayer {
  rating: number;
  rd: number;
  vol: number;
}

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function E(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}

export function updateGlicko2(
  player: GlickoPlayer,
  opponent: GlickoPlayer,
  score: 0 | 0.5 | 1
): GlickoPlayer {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.vol;

  const muJ = (opponent.rating - 1500) / SCALE;
  const phiJ = opponent.rd / SCALE;

  const gJ = g(phiJ);
  const eVal = E(mu, muJ, phiJ);
  const v = 1 / (gJ * gJ * eVal * (1 - eVal));
  const delta = v * gJ * (score - eVal);

  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const num = ex * (delta * delta - phi * phi - v - ex);
    const den = 2 * Math.pow(phi * phi + v + ex, 2);
    return num / den - (x - a) / (TAU * TAU);
  };

  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }

  const newSigma = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * gJ * (score - eVal);

  return {
    rating: Math.max(400, Math.min(3200, Math.round((newMu * SCALE + 1500) * 10) / 10)),
    rd: Math.max(45, Math.min(350, Math.round(newPhi * SCALE * 10) / 10)),
    vol: Math.max(0.03, Math.min(0.15, newSigma)),
  };
}
