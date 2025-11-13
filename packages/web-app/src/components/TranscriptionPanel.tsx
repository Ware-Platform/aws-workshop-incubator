'use client';

import { useEffect, useRef } from 'react';
import type { TranscriptionEvent } from '@agentcore-service-desk/shared-types';
import { User, Headphones } from 'lucide-react';

interface TranscriptionPanelProps {
  transcriptions: TranscriptionEvent[];
}

export function TranscriptionPanel({ transcriptions }: TranscriptionPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Auto-scroll to latest transcription
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcriptions]);

  const formatTimestamp = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString();
  };

  const getSentimentColor = (sentiment?: string) => {
    switch (sentiment) {
      case 'POSITIVE':
        return 'text-green-600';
      case 'NEGATIVE':
        return 'text-red-600';
      case 'NEUTRAL':
      default:
        return 'text-gray-600';
    }
  };

  return (
    <div className="h-full flex flex-col bg-white">
      <div className="px-6 py-4 border-b border-gray-200">
        <h2 className="text-lg font-semibold text-gray-900">Call Transcription</h2>
        <p className="text-sm text-gray-500 mt-1">Real-time speech-to-text</p>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {transcriptions.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-400">
            <div className="text-center">
              <Headphones className="w-12 h-12 mx-auto mb-2 opacity-50" />
              <p>Waiting for transcription...</p>
            </div>
          </div>
        ) : (
          transcriptions
            .filter(t => !t.isPartial)
            .map((transcription, index) => (
              <div
                key={`${transcription.timestamp}-${index}`}
                className={`flex space-x-3 ${
                  transcription.speaker === 'CLIENT' ? 'flex-row' : 'flex-row-reverse'
                }`}
              >
                <div
                  className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                    transcription.speaker === 'CLIENT'
                      ? 'bg-blue-100 text-blue-600'
                      : 'bg-purple-100 text-purple-600'
                  }`}
                >
                  {transcription.speaker === 'CLIENT' ? (
                    <User className="w-4 h-4" />
                  ) : (
                    <Headphones className="w-4 h-4" />
                  )}
                </div>

                <div
                  className={`flex-1 ${
                    transcription.speaker === 'CLIENT' ? 'text-left' : 'text-right'
                  }`}
                >
                  <div className="flex items-center space-x-2 mb-1">
                    <span
                      className={`text-xs font-medium ${
                        transcription.speaker === 'CLIENT'
                          ? 'text-blue-600'
                          : 'text-purple-600'
                      }`}
                    >
                      {transcription.speaker === 'CLIENT' ? 'Client' : 'Operator'}
                    </span>
                    <span className="text-xs text-gray-400">
                      {formatTimestamp(transcription.timestamp)}
                    </span>
                    {transcription.sentiment && (
                      <span
                        className={`text-xs ${getSentimentColor(transcription.sentiment)}`}
                      >
                        • {transcription.sentiment.toLowerCase()}
                      </span>
                    )}
                  </div>

                  <div
                    className={`inline-block px-4 py-2 rounded-lg ${
                      transcription.speaker === 'CLIENT'
                        ? 'bg-blue-50 text-gray-900'
                        : 'bg-purple-50 text-gray-900'
                    }`}
                  >
                    <p className="text-sm">{transcription.text}</p>
                    {transcription.confidence < 0.8 && (
                      <p className="text-xs text-gray-400 mt-1">
                        Low confidence ({Math.round(transcription.confidence * 100)}%)
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))
        )}
      </div>
    </div>
  );
}
