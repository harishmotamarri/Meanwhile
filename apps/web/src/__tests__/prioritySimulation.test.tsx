// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrioritySimulation } from '../components/PrioritySimulation';
import { STRINGS } from '../strings/en';

describe('PrioritySimulation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const renderSimulation = () => {
    act(() => root.render(<PrioritySimulation />));
  };

  const clickButton = (label: string) => {
    const button = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.includes(label),
    );
    if (!button) throw new Error(`Button not found: ${label}`);
    act(() => button.click());
  };

  const appIdsInList = (label: string) =>
    Array.from(container.querySelector(`[aria-label="${label}"]`)?.querySelectorAll('li') ?? [])
      .map((row) => row.getAttribute('data-app-id'))
      .filter((id): id is string => Boolean(id));

  it('shows isolated sample applications with positions, waiting times, and priorities', () => {
    renderSimulation();

    expect(container.textContent).toContain(STRINGS.prioritySimulation.modeLabel);
    expect(container.textContent).not.toContain('This simulation uses sample data only.');
    expect(container.textContent).toContain('Aisha Khan');
    expect(container.textContent).toContain('Meera Nair');
    expect(container.textContent).toContain('SIM-1041');
    expect(container.textContent).toContain('28d');
    expect(container.textContent).toContain('High');
    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelectorAll('[data-queue-dot]')).toHaveLength(6);
    expect(
      container
        .querySelector(`[aria-label="${STRINGS.prioritySimulation.boardLabel}"]`)
        ?.querySelector('[data-grid-position="5"]')
        ?.getAttribute('data-app-id'),
    ).toBe('SIM-1045');
    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel)).toEqual([
      'SIM-1041',
      'SIM-1042',
      'SIM-1043',
      'SIM-1044',
      'SIM-1045',
      'SIM-1046',
    ]);
  });

  it('reorders by priority, retains FIFO among ties, and compares the before and after queues', () => {
    renderSimulation();
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.75)
      .mockReturnValueOnce(0.4);
    clickButton(STRINGS.prioritySimulation.randomChangeButton);

    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel)).toEqual([
      'SIM-1041',
      'SIM-1042',
      'SIM-1045',
      'SIM-1043',
      'SIM-1044',
      'SIM-1046',
    ]);
    expect(container.querySelector(`[aria-label="${STRINGS.prioritySimulation.beforeLabel}"]`))
      .toBeTruthy();
    expect(container.querySelector(`[aria-label="${STRINGS.prioritySimulation.afterLabel}"]`))
      .toBeTruthy();
    expect(container.textContent).toContain(
      'Priya Iyer (SIM-1045) moved from position 5 (Low) to position 3 (High).',
    );
    expect(container.textContent).toContain('Before change');
    expect(container.textContent).toContain('After simulated change');
    expect(
      container
        .querySelector(`[aria-label="${STRINGS.prioritySimulation.boardLabel}"]`)
        ?.querySelector('[data-grid-position="3"]')
        ?.getAttribute('data-app-id'),
    ).toBe('SIM-1045');
  });

  it('resets the sample priorities and clears the comparison', () => {
    renderSimulation();
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.75)
      .mockReturnValueOnce(0);
    clickButton(STRINGS.prioritySimulation.randomChangeButton);
    const resetButton = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(STRINGS.prioritySimulation.resetButton),
    );
    expect(resetButton).toBeDefined();
    act(() => resetButton?.click());

    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel)[0]).toBe('SIM-1041');
    expect(
      container.querySelector(`[aria-label="${STRINGS.prioritySimulation.beforeLabel}"]`),
    ).toBeNull();
    expect(
      container
        .querySelector(`[aria-label="${STRINGS.prioritySimulation.currentQueueLabel}"]`)
        ?.querySelector('[data-app-id="SIM-1045"]')
        ?.textContent,
    ).toContain('Low');
  });

  it('automatically changes priorities while running and stops when paused', () => {
    vi.useFakeTimers();
    let randomCall = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => {
      randomCall += 1;
      if (randomCall === 1) return 0.75;
      if (randomCall === 2) return 0.4;
      return 0.5;
    });
    renderSimulation();
    clickButton(STRINGS.prioritySimulation.runButton);
    act(() => vi.advanceTimersByTime(1800));

    expect(container.textContent).toContain(
      'Priya Iyer (SIM-1045) moved from position 5 (Low) to position 3 (High).',
    );
    clickButton(STRINGS.prioritySimulation.pauseButton);
    const callCountWhenPaused = randomCall;
    act(() => vi.advanceTimersByTime(3600));
    expect(randomCall).toBe(callCountWhenPaused);
  });
});
