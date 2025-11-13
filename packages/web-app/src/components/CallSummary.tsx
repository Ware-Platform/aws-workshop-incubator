'use client';

import type { CallSession } from '@agentcore-service-desk/shared-types';
import { Download, FileText, FileDown } from 'lucide-react';
import { exportToText, exportToPDF } from '@/lib/export-utils';
import { TranscriptionPanel } from './TranscriptionPanel';
import { InsightsPanel } from './InsightsPanel';

interface CallSummaryProps {
  session: CallSession;
  onClose?: () => void;
}

export function CallSummary({ session, onClose }: CallSummaryProps) {
  const handleExportText = () => {
    exportToText(session);
  };

  const handleExportPDF = () => {
    exportToPDF(session);
  };

  const calculateDuration = () => {
    if (!session.endTime) return 'N/A';
    const start = new Date(session.startTime).getTime();
    const end = new Date(session.endTime).getTime();
    const diff = Math.floor((end - start) / 1000);
    const minutes = Math.floor(diff / 60);
    const seconds = diff % 60;
    return `${minutes}m ${seconds}s`;
  };

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      <div className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Call Summary</h1>
            <p className="text-sm text-gray-500 mt-1">
              Session ID: {session.sessionId}
            </p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              onClick={handleExportText}
              className="flex items-center space-x-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
            >
              <FileText className="w-4 h-4" />
              <span>Export TXT</span>
            </button>
            <button
              onClick={handleExportPDF}
              className="flex items-center space-x-2 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
            >
              <FileDown className="w-4 h-4" />
              <span>Export PDF</span>
            </button>
            {onClose && (
              <button
                onClick={onClose}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="grid grid-cols-4 gap-6">
          <div>
            <div className="text-sm text-gray-500">Client Phone</div>
            <div className="text-lg font-semibold text-gray-900 mt-1">
              {session.clientPhoneNumber}
            </div>
          </div>
          <div>
            <div className="text-sm text-gray-500">Operator</div>
            <div className="text-lg font-semibold text-gray-900 mt-1">
              {session.operatorId}
            </div>
          </div>
          <div>
            <div className="text-sm text-gray-500">Duration</div>
            <div className="text-lg font-semibold text-gray-900 mt-1">
              {calculateDuration()}
            </div>
          </div>
          <div>
            <div className="text-sm text-gray-500">Status</div>
            <div className="text-lg font-semibold text-green-600 mt-1">
              Completed
            </div>
          </div>
        </div>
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
