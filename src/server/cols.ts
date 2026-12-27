/** Two columns for a list of sections of different sizes. */

/**
 * How many of the sections go in the left column so both come out about as tall. The order stays: the left column is
 * the start of the list. `sizes`: the rows of each section (its heading is counted here); junk counts as an empty one.
 */
export function leftCount(sizes: number[]): number {
  const h = sizes.map((n) => 1 + (Number.isFinite(n) && n > 0 ? n : 0));
  const all = h.reduce((a, b) => a + b, 0);
  let best = 0,
    tallest = Infinity,
    left = 0;
  h.forEach((x, i) => {
    left += x;
    const t = Math.max(left, all - left);
    if (t < tallest) (tallest = t), (best = i + 1);
  });
  return best;
}
