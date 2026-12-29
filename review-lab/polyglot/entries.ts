export interface Entry { id: string; amount?: number; postedAt: string }

export function averageAmount(entries: Entry[]): number {
  const known = entries.filter((entry) => entry.amount);
  if (known.length === 0) return 0;
  return known.reduce((sum, entry) => sum + entry.amount!, 0) / known.length;
}

export async function saveAll(entries: Entry[], save: (entry: Entry) => Promise<void>): Promise<void> {
  entries.forEach(async (entry) => {
    await save(entry);
  });
}

export function daysBetween(start: Date, end: Date): number {
  return end.getDate() - start.getDate();
}
