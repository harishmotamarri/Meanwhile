import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Heart, LoaderCircle, MessageCircle, Send, X } from 'lucide-react';
import { api, type ChatbotMessage } from '../lib/api';
import type { AppRoute } from './TopBar';

const INITIAL_MESSAGE = "Hi, I'm here with you. You can share as much or as little as you'd like.";
const LOCAL_MESSAGE =
  "I couldn't connect to chat just now, but I'm still here with you. What feels most important right now? If you'd like to talk to a person, try Support or Urgent Help.";

interface WellbeingChatbotProps {
  onNavigate: (route: AppRoute) => void;
}

export function WellbeingChatbot({ onNavigate }: WellbeingChatbotProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatbotMessage[]>([
    { role: 'assistant', content: INITIAL_MESSAGE },
  ]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [safetyTriggered, setSafetyTriggered] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || isSending) return;

    setIsSending(true);
    setSafetyTriggered(false);
    const userMessage: ChatbotMessage = { role: 'user', content };
    const conversation: ChatbotMessage[] = [...messages, userMessage].slice(-12);
    try {
      const response = await api.chatbotReply(conversation);
      setDraft('');
      setSafetyTriggered(response.safety_triggered);
      const assistantMessage: ChatbotMessage = {
        role: 'assistant',
        content: response.reply,
      };
      if (response.safety_triggered) {
        setMessages((current) => [...current, assistantMessage].slice(-12));
      } else {
        setMessages([...conversation, assistantMessage].slice(-12));
      }
    } catch {
      setDraft('');
      const assistantMessage: ChatbotMessage = { role: 'assistant', content: LOCAL_MESSAGE };
      setMessages((current) => [...current, assistantMessage].slice(-12));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-3">
      {isOpen && (
        <section
          id="wellbeing-chat-panel"
          aria-labelledby="wellbeing-chat-title"
          className="flex h-[min(34rem,calc(100dvh-7rem))] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-[#d6e1dc] bg-white shadow-2xl"
        >
          <header className="flex items-start justify-between gap-3 bg-[#1a6354] px-4 py-3 text-white">
            <div>
              <h2 id="wellbeing-chat-title" className="font-sans text-base font-semibold">
                A little support
              </h2>
              <p className="mt-1 text-xs text-white/90">
                A kind place to pause. Not a replacement for a person.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close chat"
              className="rounded-lg p-2 text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          <div
            role="log"
            aria-label="Chat messages"
            className="flex-1 space-y-3 overflow-y-auto p-4"
          >
            {messages.map((message, index) => (
              <p
                key={`${index}-${message.role}`}
                className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                  message.role === 'user'
                    ? 'ml-auto bg-[#e7f2ee] text-[#132620]'
                    : 'mr-auto bg-[#f3f5f4] text-[#132620]'
                }`}
              >
                {message.content}
              </p>
            ))}
            {isSending && (
              <p role="status" className="flex items-center gap-2 text-sm text-[#52655e]">
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                Taking a moment to respond...
              </p>
            )}
          </div>

          {safetyTriggered && (
            <aside className="border-t border-[#e1e6e3] bg-[#fff8f1] p-3">
              <p className="text-sm font-semibold text-[#132620]">
                If you are in immediate danger, call 112.
              </p>
              <a
                href="tel:14416"
                className="mt-1 inline-block min-h-[44px] py-2 text-sm font-semibold text-[#1a6354] underline"
              >
                Call Tele-MANAS: 14416
              </a>
              <button
                type="button"
                onClick={() => onNavigate('/urgent')}
                className="ml-3 min-h-[44px] text-sm font-semibold text-[#1a6354] underline"
              >
                Open Urgent Help
              </button>
            </aside>
          )}

          <form onSubmit={sendMessage} className="border-t border-[#e1e6e3] p-3">
            <label htmlFor="wellbeing-chat-input" className="sr-only">
              Your message
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="wellbeing-chat-input"
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                disabled={isSending}
                maxLength={1200}
                rows={2}
                placeholder="What's on your mind?"
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-[#cbd6d1] px-3 py-2 text-sm text-[#132620] outline-none focus:border-[#1a6354] focus:ring-2 focus:ring-[#1a6354]/20"
              />
              <button
                type="submit"
                disabled={!draft.trim() || isSending}
                aria-label="Send message"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#1a6354] text-white hover:bg-[#144f43] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={18} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#52655e]">
              Messages may be sent to Groq for a reply; this chat isn't saved to your account. For
              urgent help, use{' '}
              <button
                type="button"
                onClick={() => onNavigate('/urgent')}
                className="font-semibold underline"
              >
                Urgent Help
              </button>
              .
            </p>
          </form>
        </section>
      )}

      <button
        type="button"
        aria-label={isOpen ? 'Close support chat' : 'Not feeling good? Talk to me'}
        aria-expanded={isOpen}
        aria-controls={isOpen ? 'wellbeing-chat-panel' : undefined}
        onClick={() => setIsOpen((open) => !open)}
        className="flex min-h-[52px] max-w-full items-center gap-2 rounded-full bg-[#1a6354] px-4 py-3 text-left text-sm font-semibold text-white shadow-lg hover:bg-[#144f43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
      >
        {isOpen ? (
          <X size={20} aria-hidden="true" />
        ) : (
          <>
            <Heart size={19} aria-hidden="true" />
            <span>Not feeling good? Talk to me</span>
            <MessageCircle size={18} aria-hidden="true" />
          </>
        )}
      </button>
    </div>
  );
}
