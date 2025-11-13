'use client';

import { useState, useEffect } from 'react';
import type { CallSession, TranscriptionEvent, InsightData } from '@agentcore-service-desk/shared-types';
import { useWebSocket } from '@/hooks/useWebSocket';
import { CallSession as CallSessionComponent } from '@/components/CallSession';
import { CallSummary } from '@/components/CallSummary';
import { Phone, Wifi, WifiOff } from 'lucide-react';

export default function Home() {
  const [session, setSession] = useState<CallSession | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [completedSession, setCompletedSession] = useState<CallSession | null>(null);

  const websocketUrl = process.env.NEXT_PUBLIC_WEBSOCKET_URL || null;
  const { status, lastMessage, sendMessage } = useWebSocket(websocketUrl);

  useEffect(() => {
    if (!lastMessage) return;

    switch (lastMessage.type) {
      case 'session_start':
        setSession(lastMessage.data);
        setShowSummary(false);
        break;

      case 'transcription':
        if (session) {
          setSession({
            ...session,
            transcriptionEvents: [...session.transcriptionEvents, lastMessage.data],
          });
        }
        break;

      case 'insight':
        if (session) {
          setSession({
            ...session,
            insights: [...session.insights, lastMessage.data],
          });
        }
        break;

      case 'session_end':
        if (session && session.sessionId === lastMessage.data.sessionId) {
          const endedSession = {
            ...session,
            status: 'ended' as const,
            endTime: new Date().toISOString(),
          };
          setCompletedSession(endedSession);
          setShowSummary(true);
          setSession(null);
        }
        break;
    }
  }, [lastMessage, session]);

  const handleEndCall = () => {
    if (session) {
      sendMessage({
        action: 'end_session',
        sessionId: session.sessionId,
      });
    }
  };

  const handleCloseSummary = () => {
    setShowSummary(false);
    setCompletedSession(null);
  };

  if (showSummary && completedSession) {
    return <CallSummary session={completedSession} onClose={handleCloseSummary} />;
  }

  if (session) {
    return <CallSessionComponent session={session} onEndCall={handleEndCall} />;
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
      <div className="max-w-2xl w-full">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-primary-100 rounded-full mb-4">
            <Phone className="w-8 h-8 text-primary-600" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            AgentCore Service Desk
          </h1>
          <p className="text-gray-600">
            Real-time call handling with intelligent agent orchestration
          </p>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-semibold text-gray-900">Connection Status</h2>
            <div className="flex items-center space-x-2">
              {status === 'connected' ? (
                <>
                  <Wifi className="w-5 h-5 text-green-600" />
                  <span className="text-sm font-medium text-green-600">Connected</span>
                </>
              ) : status === 'connecting' || status === 'reconnecting' ? (
                <>
                  <Wifi className="w-5 h-5 text-yellow-600 animate-pulse" />
                  <span className="text-sm font-medium text-yellow-600">
                    {status === 'connecting' ? 'Connecting...' : 'Reconnecting...'}
                  </span>
                </>
              ) : (
                <>
                  <WifiOff className="w-5 h-5 text-red-600" />
                  <span className="text-sm font-medium text-red-600">Disconnected</span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
              <h3 className="text-lg font-semibold text-blue-900 mb-3">Features</h3>
              <ul className="space-y-2 text-sm text-blue-800">
                <li className="flex items-start">
                  <span className="mr-2">•</span>
                  <span>Real-time call transcription with speaker identification</span>
                </li>
                <li className="flex items-start">
                  <span className="mr-2">•</span>
                  <span>AI-powered insights from HaloPSA tickets</span>
                </li>
                <li className="flex items-start">
                  <span className="mr-2">•</span>
                  <span>Knowledge base article suggestions from Confluence</span>
                </li>
                <li className="flex items-start">
                  <span className="mr-2">•</span>
                  <span>Call summary and export functionality</span>
                </li>
              </ul>
            </div>

            {!websocketUrl && (
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                <p className="text-sm text-yellow-800">
                  <strong>Configuration Required:</strong> Set NEXT_PUBLIC_WEBSOCKET_URL in your
                  environment variables to connect to the WebSocket API.
                </p>
              </div>
            )}

            <div className="text-center text-sm text-gray-500 pt-4">
              Waiting for incoming call...
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
