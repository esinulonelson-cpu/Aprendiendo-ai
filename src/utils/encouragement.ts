const HIGH_SCORE_QUOTES = [
  "Steady effort turns challenging concepts into lasting mastery. Keep going.",
  "Sharp recall and clear thinking—carry this momentum into your next lesson.",
  "Great work. Consistent practice makes complex ideas feel natural.",
];

const STEADY_SCORE_QUOTES = [
  "Every question you work through strengthens your understanding. Keep moving forward.",
  "Progress beats perfection—each step brings the bigger picture into focus.",
  "Real learning happens in the effort between attempts. Keep up the good work.",
];

const GROWTH_SCORE_QUOTES = [
  "Every mistake highlights exactly what to sharpen next—stay curious and keep going.",
  "Growth takes patience. Review the explanations and your next attempt will be stronger.",
  "Even the toughest subjects yield to steady curiosity—do not give up.",
];

export function getQuizEncouragementQuote(
  seed: string,
  score: number,
  total: number
): string {
  const ratio = total > 0 ? score / total : 1;
  const pool =
    ratio >= 0.8
      ? HIGH_SCORE_QUOTES
      : ratio >= 0.5
        ? STEADY_SCORE_QUOTES
        : GROWTH_SCORE_QUOTES;

  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return pool[hash % pool.length];
}
