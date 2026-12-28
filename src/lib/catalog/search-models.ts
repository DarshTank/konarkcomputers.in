const compact = (text: string) => text.toLowerCase().replace(/[^a-z0-9+]/g, '');

/**
 * Models matching every word typed, in any order: "ryzen 5600", "i5 14400f",
 * "am4 5600g", "msi b760m ddr4". Closest names first. `extra` gives further
 * text to search in, such as the socket.
 */
export function searchModels<T extends { name: string }>(models: T[], query: string, extra: (model: T) => string): T[] {
  const words = query.toLowerCase().split(/[\s-]+/).map(compact).filter(Boolean);
  if (words.length === 0) return models;
  const scored: { model: T; score: number }[] = [];
  for (const model of models) {
    const nameWords = model.name.toLowerCase().split(/[\s-]+/);
    const name = compact(model.name);
    const other = compact(extra(model));
    let score = 0;
    for (const word of words) {
      if (nameWords.includes(word)) continue;
      if (nameWords.some((part) => part.startsWith(word))) score += 1;
      else if (name.includes(word)) score += 2;
      else if (other.includes(word)) score += 3;
      else {
        score = Infinity;
        break;
      }
    }
    if (score < Infinity) scored.push({ model, score });
  }
  return scored.sort((a, b) => a.score - b.score).map(({ model }) => model);
}
