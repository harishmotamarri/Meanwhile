import { describe, expect, it } from 'vitest';
import {
  countSelectedBlocks,
  createEmptyAvailabilityGrid,
  isBlockSelected,
  toggleAvailabilityCell,
} from '../lib/availability';

describe('availability grid helpers', () => {
  it('creates 15 weekday blocks initialized to false', () => {
    const grid = createEmptyAvailabilityGrid();
    expect(grid).toHaveLength(15);
    expect(countSelectedBlocks(grid)).toBe(0);
  });

  it('toggles individual weekday/block cells cleanly', () => {
    let grid = createEmptyAvailabilityGrid();
    grid = toggleAvailabilityCell(grid, 1, 'morning');
    grid = toggleAvailabilityCell(grid, 3, 'afternoon');
    expect(countSelectedBlocks(grid)).toBe(2);
    expect(isBlockSelected(grid, 1, 'morning')).toBe(true);
    expect(isBlockSelected(grid, 3, 'afternoon')).toBe(true);
    expect(isBlockSelected(grid, 2, 'midday')).toBe(false);

    grid = toggleAvailabilityCell(grid, 1, 'morning');
    expect(isBlockSelected(grid, 1, 'morning')).toBe(false);
    expect(countSelectedBlocks(grid)).toBe(1);
  });
});
