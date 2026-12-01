/**
 * Compare two dotted semantic version strings (e.g. "1.0.10" vs "1.0.12").
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a?: string | null, b?: string | null): number {
  const parse = (v?: string | null) =>
    (v || '')
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

  const partsA = parse(a);
  const partsB = parse(b);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const numA = partsA[i] || 0;
    const numB = partsB[i] || 0;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

export function isVersionGte(installed?: string | null, target?: string | null): boolean {
  if (!installed || !target) return false;
  return compareSemver(installed, target) >= 0;
}

export function isVersionLessThan(installed?: string | null, target?: string | null): boolean {
  if (!target) return false;
  if (!installed) return true;
  return compareSemver(installed, target) < 0;
}
