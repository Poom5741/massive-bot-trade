import { describe, test, expect } from 'vitest';
import { sampleDirichletUniform, clampWeights } from '../src/utils/dirichlet';

describe('Dirichlet Sampling', () => {
  test('should produce deterministic results with same seed', () => {
    const seed1 = 'test-seed-123';
    const seed2 = 'test-seed-123';
    const seed3 = 'different-seed';

    const result1 = sampleDirichletUniform(5, seed1);
    const result2 = sampleDirichletUniform(5, seed2);
    const result3 = sampleDirichletUniform(5, seed3);

    expect(result1).toEqual(result2);
    expect(result1).not.toEqual(result3);

    const sum = result1.reduce((acc, val) => acc + val, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(1e-10);
  });

  test('should clamp weights correctly', () => {
    const weights = [0.1, 0.2, 0.3, 0.4];
    const minPct = 0.15;
    const maxPct = 0.35;

    const clamped = clampWeights(weights, minPct, maxPct);

    clamped.forEach(w => {
      expect(w).toBeGreaterThanOrEqual(minPct);
      expect(w).toBeLessThanOrEqual(maxPct);
    });

    const sum = clamped.reduce((acc, val) => acc + val, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(1e-10);
  });
});