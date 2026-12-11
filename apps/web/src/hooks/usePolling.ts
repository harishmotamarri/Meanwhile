import { useEffect, useRef } from 'react';

export interface UsePollingOptions {
  enabled?: boolean;
  intervalMs?: number;
  pauseWhenHidden?: boolean;
}

export function isPollingActive(
  enabled: boolean,
  isHidden: boolean,
  pauseWhenHidden = true,
): boolean {
  if (!enabled) return false;
  if (pauseWhenHidden && isHidden) return false;
  return true;
}

export function usePolling(
  callback: () => void | Promise<void>,
  options: UsePollingOptions = {},
): void {
  const { enabled = true, intervalMs = 10_000, pauseWhenHidden = true } = options;
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    let timerId: number | null = null;

    const tick = () => {
      const hidden = typeof document !== 'undefined' ? document.hidden : false;
      if (isPollingActive(enabled, hidden, pauseWhenHidden)) {
        void savedCallback.current();
      }
    };

    const start = () => {
      if (timerId !== null) return;
      timerId = window.setInterval(tick, intervalMs);
    };

    const stop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const handleVisibility = () => {
      const hidden = typeof document !== 'undefined' ? document.hidden : false;
      if (isPollingActive(enabled, hidden, pauseWhenHidden)) {
        void savedCallback.current();
        start();
      } else {
        stop();
      }
    };

    if (!pauseWhenHidden || (typeof document !== 'undefined' && !document.hidden)) {
      start();
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      stop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [enabled, intervalMs, pauseWhenHidden]);
}
