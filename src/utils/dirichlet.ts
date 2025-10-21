import seedrandom from 'seedrandom';

export function sampleDirichlet(alpha: number[], seed: string): number[] {
  const rng = seedrandom(seed);
  const samples: number[] = [];

  for (const a of alpha) {
    const u = rng();
    const sample = -Math.log(u) / a;
    samples.push(sample);
  }

  const sum = samples.reduce((acc, val) => acc + val, 0);
  return samples.map(val => val / sum);
}

export function sampleDirichletUniform(k: number, seed: string): number[] {
  const alpha = new Array(k).fill(1.0);
  return sampleDirichlet(alpha, seed);
}

export function clampWeights(
  weights: number[],
  minPct: number,
  maxPct: number,
  epsilon = 1e-10
): number[] {
  const total = weights.reduce((acc, val) => acc + val, 0);
  const normalized = weights.map(w => w / total);

  let clamped = normalized.map(w => {
    if (w < minPct) return minPct;
    if (w > maxPct) return maxPct;
    return w;
  });

  // Iteratively adjust towards sum = 1 while respecting bounds
  const maxIter = 1000;
  for (let iter = 0; iter < maxIter; iter++) {
    const sum = clamped.reduce((acc, val) => acc + val, 0);
    const diff = 1 - sum;
    if (Math.abs(diff) < epsilon) break;

    const adjustableIdx: number[] = [];
    const capacities: number[] = [];

    for (let i = 0; i < clamped.length; i++) {
      const w = clamped[i];
      if (w > minPct + epsilon && w < maxPct - epsilon) {
        adjustableIdx.push(i);
        const capacity = diff > 0 ? (maxPct - w) : (w - minPct);
        capacities.push(Math.max(0, capacity));
      }
    }

    const totalCapacity = capacities.reduce((acc, val) => acc + val, 0);
    if (adjustableIdx.length === 0 || totalCapacity <= epsilon) {
      // No room to adjust further without violating bounds
      break;
    }

    for (let k = 0; k < adjustableIdx.length; k++) {
      const i = adjustableIdx[k];
      const share = capacities[k] / totalCapacity;
      const delta = diff * share;
      const next = clamped[i] + delta;
      clamped[i] = Math.max(minPct, Math.min(maxPct, next));
    }
  }

  return clamped;
}