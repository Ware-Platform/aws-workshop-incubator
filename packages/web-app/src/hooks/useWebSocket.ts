'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import type { WebSocketMessage } from '@agentcore-service-desk/shared-types';
import { WebSocketClient, ConnectionStatus } from '@/lib/websocket-client';

export function useWebSocket(url: string | null) {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const clientRef = useRef<WebSocketClient | null>(null);

  useEffect(() => {
    if (!url) {
      return;
    }

    const client = new WebSocketClient({
      url,
      onMessage: (message) => {
        setLastMessage(message);
      },
      onStatusChange: (newStatus) => {
        setStatus(newStatus);
      },
      onError: (err) => {
        setError(err);
      },
    });

    clientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [url]);

  const sendMessage = useCallback((message: any) => {
    clientRef.current?.send(message);
  }, []);

  return {
    status,
    lastMessage,
    error,
    sendMessage,
  };
}
