import { Bot, Send, UserCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api, type ManagedSlot } from '../lib/api';
import { formatIstDateTime } from '../lib/time';
import type { AiSupportConversation } from '../types';

interface AiSupportChatProps {
  initialConversation: AiSupportConversation;
  onSafetyTriggered: () => void;
  onEscalatedToHuman: (slots: ManagedSlot[], waitlistStatus: string) => void;
  onEnded: () => void;
}

export function AiSupportChat({
  initialConversation,
  onSafetyTriggered,
  onEscalatedToHuman,
  onEnded,
}: AiSupportChatProps) {
  const [conversation, setConversation] = useState<AiSupportConversation>(initialConversation);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);

  const isClosed = conversation.status !== 'active';

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || busy || isClosed) return;
    setBusy(true);
    setErrorMsg(null);
    setLastFailedMessage(null);
    const clientMessageId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `msg-${Date.now()}`;
    try {
      const res = await api.sendAiSupportMessage(
        conversation.conversation_id,
        trimmed,
        clientMessageId,
      );
      if (res.safety_triggered) {
        onSafetyTriggered();
        return;
      }
      setConversation(res.conversation);
      setInput('');
      if (res.ai_unavailable && res.ai_error) {
        setErrorMsg(`${res.ai_error} Human support remains available below.`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not send message. You can retry or request human support.',
      );
      setLastFailedMessage(trimmed);
    } finally {
      setBusy(false);
    }
  };

  const handleEndConversation = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await api.endAiSupportConversation(conversation.conversation_id);
      setConversation(updated);
      onEnded();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to end conversation.');
    } finally {
      setBusy(false);
    }
  };

  const handleEscalateToHuman = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.escalateAiSupportToHuman(conversation.conversation_id);
      setConversation(res.conversation);
      onEscalatedToHuman(res.available_slots, res.waitlist_status);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch to human support.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="ai-chat-heading"
      className="rounded-xl border border-[#d8e5e0] bg-white p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e1e6e3] pb-4">
        <div className="flex items-center gap-2.5">
          <Bot className="h-5 w-5 text-[#1a6354]" aria-hidden="true" />
          <div>
            <h2 id="ai-chat-heading" className="text-base font-bold text-[#132620]">
              Meanwhile AI Support Assistant
            </h2>
            <p className="text-xs text-[#52655e]">
              AI Support Assistant provides general guidance and does not replace human support. You
              can request a human adviser whenever you need.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isClosed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEndConversation()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs font-semibold text-[#52655e] hover:bg-[#f3f5f4] hover:text-[#132620] disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>End conversation</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEscalateToHuman()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1a6354] px-3.5 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Request Human Support</span>
          </button>
        </div>
      </div>

      {/* Conversation history */}
      <div className="max-h-96 space-y-3 overflow-y-auto rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-4">
        {conversation.messages.map((msg) => {
          const isStudent = msg.role === 'student';
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isStudent ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  isStudent
                    ? 'bg-[#1a6354] text-white'
                    : 'border border-[#e1e6e3] bg-white text-[#132620]'
                }`}
              >
                {msg.content}
              </div>
              <span className="font-mono-num mt-1 text-[10px] text-[#52655e]">
                {isStudent ? 'You' : 'AI Support'} · {formatIstDateTime(msg.created_at)}
              </span>
            </div>
          );
        })}

        {busy && (
          <div className="flex items-start">
            <div className="rounded-xl border border-[#e1e6e3] bg-white px-4 py-2 text-xs text-[#52655e]">
              AI Support Assistant is typing...
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]"
        >
          <span>{errorMsg}</span>
          {lastFailedMessage && (
            <button
              type="button"
              onClick={() => void sendMessage(lastFailedMessage)}
              className="rounded-md border border-[#fecaca] bg-white px-2.5 py-1 font-semibold text-[#991b1b] hover:bg-[#fee2e2]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!isClosed ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            maxLength={1500}
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a follow-up question or share what you'd like to focus on..."
            aria-label="Message AI Support Assistant"
            className="min-h-[42px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1a6354] px-4 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      ) : (
        <p className="text-xs font-medium text-[#52655e]">
          This AI conversation is {conversation.status.replace('_', ' ')}. You can continue with
          consent approval and human adviser support below.
        </p>
      )}
    </section>
  );
}
