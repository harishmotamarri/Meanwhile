// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WellbeingChatbot } from '../components/WellbeingChatbot';
import { api } from '../lib/api';

vi.mock('../lib/api', () => ({
  api: {
    chatbotReply: vi.fn(),
  },
}));

describe('WellbeingChatbot', () => {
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
    vi.clearAllMocks();
  });

  const renderChat = (variant: 'student' | 'adviser' = 'student') => {
    act(() => root.render(<WellbeingChatbot variant={variant} onNavigate={vi.fn()} />));
  };

  const clickButton = (text: string) => {
    const button = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.includes(text),
    );
    if (!button) throw new Error(`Button not found: ${text}`);
    act(() => button.click());
  };

  const enterMessage = (content: string) => {
    const input = container.querySelector('textarea');
    if (!input) throw new Error('Chat message input not found');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        input,
        content,
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('opens from the support prompt and sends messages to the API', async () => {
    vi.mocked(api.chatbotReply).mockResolvedValue({
      reply: 'That sounds difficult. What part feels hardest today?',
      safety_triggered: false,
      source: 'groq',
    });

    renderChat();
    clickButton('Not feeling good? Talk to me');
    enterMessage('I feel overwhelmed.');
    await act(async () => {
      const form = container.querySelector('form');
      if (!form) throw new Error('Chat form not found');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain(
      'That sounds difficult. What part feels hardest today?',
    );
    expect(api.chatbotReply).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ role: 'user', content: 'I feel overwhelmed.' }),
      ]),
    );
  });

  it('does not retain a safety-matched message and offers urgent help', async () => {
    vi.mocked(api.chatbotReply).mockResolvedValue({
      reply: "I'm glad you reached out. Call 112 if you are in immediate danger.",
      safety_triggered: true,
      helplines: [{ name: 'Emergency Services', number: '112' }],
    });

    renderChat();
    clickButton('Not feeling good? Talk to me');
    enterMessage('I want to kill myself.');
    await act(async () => {
      const form = container.querySelector('form');
      if (!form) throw new Error('Chat form not found');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain(
      "I'm glad you reached out. Call 112 if you are in immediate danger.",
    );
    expect(container.textContent).not.toContain('I want to kill myself.');
    expect(container.textContent).toContain('Open Urgent Help');
  });

  it('opens the adviser assist chat with the same talk-to-me launcher', async () => {
    vi.mocked(api.chatbotReply).mockResolvedValue({
      reply: 'Review the waitlist request yourself. People decide every change.',
      safety_triggered: false,
      source: 'groq',
    });

    renderChat('adviser');
    clickButton('Any doubts on how to assist students? Talk to me');
    enterMessage('How do I approve someone onto the waiting list?');
    await act(async () => {
      const form = container.querySelector('form');
      if (!form) throw new Error('Chat form not found');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain(
      'Review the waitlist request yourself. People decide every change.',
    );
    expect(container.textContent).not.toContain('Not feeling good? Talk to me');
  });
});
