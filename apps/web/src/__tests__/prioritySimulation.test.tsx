// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
  });

  const renderSimulation = () => {
    act(() => root.render(<PrioritySimulation />));
  };

  const changePriority = (applicationId: string, priority: string) => {
    const select = container.querySelector<HTMLSelectElement>(
      `select[aria-label="${STRINGS.prioritySimulation.priorityForLabel} ${applicationId}"]`,
    );
    if (!select) throw new Error(`Priority selector not found for ${applicationId}`);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        select,
        priority,
      );
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };

  const appIdsInList = (label: string) =>
    Array.from(container.querySelector(`[aria-label="${label}"]`)?.querySelectorAll('li') ?? [])
      .map((row) => row.getAttribute('data-app-id'))
      .filter((id): id is string => Boolean(id));

  it('shows isolated sample applications with positions, waiting times, and priorities', () => {
    renderSimulation();

    expect(container.textContent).toContain(STRINGS.prioritySimulation.modeLabel);
    expect(container.textContent).toContain(STRINGS.prioritySimulation.safetyNote);
    expect(container.textContent).toContain('SIM-1041');
    expect(container.textContent).toContain('28 days waiting');
    expect(container.textContent).toContain('High');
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
    changePriority('SIM-1045', 'High');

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
      'SIM-1045 moved from position 5 (Low) to position 3 (High).',
    );
    expect(container.textContent).toContain('Before change');
    expect(container.textContent).toContain('After simulated change');
  });

  it('registers a mock complaint and moves its higher priority to the front automatically', () => {
    renderSimulation();
    const registerButton = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(STRINGS.prioritySimulation.registerButton),
    );
    expect(registerButton).toBeDefined();
    act(() => registerButton?.click());

    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel)[0]).toBe('SIM-1047');
    expect(container.textContent).toContain('SIM-1047 registered with Critical priority');
    expect(
      container.querySelector(`[aria-label="${STRINGS.prioritySimulation.beforeLabel}"]`),
    ).toBeTruthy();
    expect(
      container.querySelector(`[aria-label="${STRINGS.prioritySimulation.afterLabel}"]`),
    ).toBeTruthy();

    const registrationPriority = container.querySelector<HTMLSelectElement>(
      '#mock-complaint-priority',
    );
    expect(registrationPriority).toBeDefined();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        registrationPriority,
        'High',
      );
      registrationPriority?.dispatchEvent(new Event('change', { bubbles: true }));
      registerButton?.click();
    });
    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel).slice(0, 4)).toEqual([
      'SIM-1047',
      'SIM-1041',
      'SIM-1042',
      'SIM-1048',
    ]);
    expect(container.textContent).toContain(
      'SIM-1048 registered with High priority and placed at position 4.',
    );
  });

  it('resets the sample priorities and clears the comparison', () => {
    renderSimulation();
    changePriority('SIM-1045', 'Critical');
    const resetButton = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(STRINGS.prioritySimulation.resetButton),
    );
    expect(resetButton).toBeDefined();
    act(() => resetButton?.click());

    expect(appIdsInList(STRINGS.prioritySimulation.currentQueueLabel)[0]).toBe('SIM-1041');
    expect(
      container.querySelector(`[aria-label="${STRINGS.prioritySimulation.beforeLabel}"]`),
    ).toBeNull();
    const select = container.querySelector<HTMLSelectElement>(
      `select[aria-label="${STRINGS.prioritySimulation.priorityForLabel} SIM-1045"]`,
    );
    expect(select?.value).toBe('Low');
  });
});
