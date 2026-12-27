export interface HistoryPage {
  page: number;
  cursor?: string;
}

export const initialHistoryPage: HistoryPage = { page: 1 };

// An explicit null is the end. Only a missing cursor means a legacy panel.
export function nextHistoryPage(cursor: string | null | undefined, pages: number, legacy: number | undefined): HistoryPage | undefined {
  if (cursor === undefined) return legacy === undefined ? undefined : { page: legacy };
  return cursor ? { page: Math.min(200, pages + 1), cursor } : undefined;
}

export function historyMotion(index: number, reduced: boolean | null) {
  return {
    initial: reduced ? false as const : { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduced ? 0 : 0.18, delay: reduced ? 0 : Math.min(index % 20, 5) * 0.025 },
  };
}

export function uniqueRows<T extends { id?: string | number | null }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (row.id == null || row.id === "") return true;
    const key = String(row.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
