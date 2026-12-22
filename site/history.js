export function buildHistory(snapshots) {
  const ordered = [...snapshots].sort((a, b) => {
    const key = month => `${month.slice(3)}-${month.slice(0, 2)}`;
    return key(a.month).localeCompare(key(b.month));
  });
  const latest = ordered.at(-1);
  if (!latest) return { months: [], rows: [] };
  const ranks = ordered.map(snapshot => new Map(snapshot.rankings.map(row => [row.name, row.rank])));
  return {
    months: ordered.map(snapshot => snapshot.month),
    rows: latest.rankings.map(row => ({
      ...row,
      ranks: ranks.map(month => month.get(row.name) ?? null),
    })),
  };
}
