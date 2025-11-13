'use client';

import { Phone } from 'lucide-react';

interface SessionHeaderProps {
  clientPhoneNumber: string;
  operatorId: string;
  startTime: string;
}

export function SessionHeader({ clientPhoneNumber, operatorId, startTime }: SessionHeaderProps) {
  const formatTime = (isoString: string) => {
    return new Date(isoString).toLocaleTimeString();
  };

  return (
    <div className="bg-white border-b border-gray-200 px-6 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2">
            <Phone className="w-5 h-5 text-primary-600" />
            <div>
              <div className="text-sm text-gray-500">Client</div>
              <div className="text-lg font-semibold text-gray-900">{clientPhoneNumber}</div>
            </div>
          </div>
          <div className="h-8 w-px bg-gray-300" />
          <div>
            <div className="text-sm text-gray-500">Operator</div>
            <div className="text-lg font-semibold text-gray-900">{operatorId}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-sm text-gray-500">Call Started</div>
          <div className="text-lg font-semibold text-gray-900">{formatTime(startTime)}</div>
        </div>
      </div>
    </div>
  );
}
