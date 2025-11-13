'use client';

import { useEffect, useState } from 'react';
import type { CallSession as CallSessionType } from '@agentcore-service-desk/shared-types';
import { SessionHeader } from './SessionHeader';
import { SessionStatus } from './SessionStatus';
import { TranscriptionPanel } from './TranscriptionPanel';
import { InsightsPanel } from './InsightsPanel';

interface CallSessionProps {
  session: CallSessionType;
  onEndCall?: () => void;
}

export function CallSession({ session, onEndCall }: CallSessionProps) {
  const [duration, setDuration] = useState<string>('00:00');

  useEffect(() => {
    if (session.status !== 'active') {
      return;
    }

    const startTime = new Date(session.startTime).getTime();
    const interval = setInterval(() => {
      const now = Date.now();
      const diff = Math.floor((now - startTime) / 1000);
      const minutes = Math.floor(diff / 60);
      const seconds = diff % 60;
      setDuration(`${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`);
    }, 1000);

    return () => clearInterval(interval);
  }, [session.startTime, session.status]);

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      <SessionHeader
        clientPhoneNumber={session.clientPhoneNumber}
        operatorId={session.operatorId}
        startTime={session.startTime}
      />
      
      <div className="px-6 py-3 bg-white border-b border-gray-200 flex items-center justify-between">
        <SessionStatus status={session.status} duration={duration} />
        {session.status === 'active' && onEndCall && (
          <button
            onClick={onEndCall}
            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
          >
            End Call
          </button>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-hidden">
          <TranscriptionPanel transcriptions={session.transcriptionEvents} />
        </div>
        <div className="w-96 border-l border-gray-200 overflow-hidden">
          <InsightsPanel insights={session.insights} />
        </div>
      </div>
    </div>
  );
}
