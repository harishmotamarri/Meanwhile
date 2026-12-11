export type BlockCode = 'morning' | 'midday' | 'afternoon';

export interface AvailabilityCell {
  day_of_week: number; // 1..5
  block_code: BlockCode;
  available: boolean;
}

export const DAYS_OF_WEEK = [1, 2, 3, 4, 5] as const;
export const BLOCK_CODES: BlockCode[] = ['morning', 'midday', 'afternoon'];

export function createEmptyAvailabilityGrid(): AvailabilityCell[] {
  const cells: AvailabilityCell[] = [];
  for (const d of DAYS_OF_WEEK) {
    for (const b of BLOCK_CODES) {
      cells.push({ day_of_week: d, block_code: b, available: false });
    }
  }
  return cells;
}

export function toggleAvailabilityCell(
  cells: AvailabilityCell[],
  dayOfWeek: number,
  blockCode: BlockCode,
): AvailabilityCell[] {
  return cells.map((cell) =>
    cell.day_of_week === dayOfWeek && cell.block_code === blockCode
      ? { ...cell, available: !cell.available }
      : cell,
  );
}

export function countSelectedBlocks(cells: AvailabilityCell[]): number {
  return cells.filter((c) => c.available).length;
}

export function isBlockSelected(
  cells: AvailabilityCell[],
  dayOfWeek: number,
  blockCode: BlockCode,
): boolean {
  return Boolean(
    cells.find((c) => c.day_of_week === dayOfWeek && c.block_code === blockCode)?.available,
  );
}
