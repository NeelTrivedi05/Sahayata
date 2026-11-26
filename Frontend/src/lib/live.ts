import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { IssueSummary } from './types';

/** Keeps every open page current: on each `issue.updated` push, refetch what depends on it. */
export function useLiveUpdates(): void {
  const qc = useQueryClient();
  useEffect(() => {
    let ws: WebSocket | null = null;
    let retry = 1000;
    let timer: number | undefined;
    let ping: number | undefined;
    let closed = false;

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      ws.onopen = () => {
        retry = 1000;
        ping = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('ping'), 25_000);
      };
      ws.onmessage = (e) => {
        if (e.data === 'pong') return;
        try {
          const msg = JSON.parse(String(e.data)) as { event: string; data: IssueSummary };
          if (msg.event !== 'issue.updated') return;
          void qc.invalidateQueries({ queryKey: ['issue', msg.data.number] });
          void qc.invalidateQueries({ queryKey: ['issues'] });
          void qc.invalidateQueries({ queryKey: ['stats'] });
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        window.clearInterval(ping);
        if (closed) return;
        timer = window.setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      window.clearInterval(ping);
      ws?.close();
    };
  }, [qc]);
}
