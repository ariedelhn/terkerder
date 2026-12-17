/** 100% coverage sits on the yellow/green edge. Spare room runs into the green. */
export function gaugePosition(cover: number): number {
  const pct = cover * 100;
  const greenEdge = 68;
  if (pct <= 70) return 4;
  if (pct >= 140) return 96;
  if (pct <= 100) return 4 + ((pct - 70) / 30) * (greenEdge - 4);
  return greenEdge + ((pct - 100) / 40) * (96 - greenEdge);
}
