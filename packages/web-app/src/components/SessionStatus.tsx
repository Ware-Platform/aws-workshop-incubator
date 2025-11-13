'use client';

import { Circle, CheckCircle } from 'lucide-react';

interface SessionStatusProps {
  status: 'active' | 'ended';
  duration?: string;
}

export function SessionStatus({ status, duration }: SessionStatusProps) {
  return (
    <div className="flex items-center space-x-2">
      {status === 'active' ? (
        <>
          <Circle className="w-3 h-3 text-green-500 fill-green-500 animate-pulse" />
          <span className="text-sm font-medium text-green-700">Call Active</span>
        </>
      ) : (
        <>
          <CheckCircle className="w-4 h-4 text-gray-500" />
          <span className="text-sm font-medium text-gray-700">Call Ended</span>
        </>
      )}
      {duration && (
        <span className="text-sm text-gray-500 ml-2">({duration})</span>
      )}
    </div>
  );
}
