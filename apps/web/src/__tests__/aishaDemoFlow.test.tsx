// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../pages/HomePage';
import { IntakePage } from '../pages/IntakePage';
import { STRINGS } from '../strings/en';

describe("Aisha's demo flow", () => {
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

  it('offers the demo entry point only to Aisha preview sign-in', () => {
    const onNavigate = vi.fn();
    const props = {
      user: {
        id: 'aisha-id',
        student_ref: 'STU-AISHA',
        display_name: 'Aisha Khan',
        email: 'aisha@example.edu',
        role: 'student',
        is_minor: false,
        mock_auth: true,
      },
      waitlist: null,
      notifications: [],
      onNavigate,
      onOpenConsent: vi.fn(),
      onMarkRead: vi.fn(),
      onSignOut: vi.fn(),
    };

    act(() => root.render(<HomePage {...props} />));
    const demoButton = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(STRINGS.demoFlow.startButton),
    );
    expect(demoButton).toBeDefined();
    act(() => demoButton?.click());
    expect(onNavigate).toHaveBeenCalledWith('/intake');

    act(() =>
      root.render(
        <HomePage {...props} user={{ ...props.user, student_ref: 'STU-ROHAN' }} />,
      ),
    );
    expect(container.textContent).not.toContain(STRINGS.demoFlow.heading);
  });

  it('prefills the fictional request without submitting it automatically', () => {
    const onSubmitIntake = vi.fn().mockResolvedValue(undefined);
    act(() =>
      root.render(
        <IntakePage
          initialRawText={STRINGS.demoFlow.sampleComplaint}
          isDemoScenario
          onSubmitIntake={onSubmitIntake}
          errorMsg={null}
        />,
      ),
    );

    expect(container.querySelector('textarea')?.value).toBe(STRINGS.demoFlow.sampleComplaint);
    expect(container.textContent).toContain(STRINGS.demoFlow.intakeHint);
    expect(onSubmitIntake).not.toHaveBeenCalled();
  });
});
