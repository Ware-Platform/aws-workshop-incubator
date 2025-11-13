'use client';

import { useEffect, useRef } from 'react';
import type { InsightData, TicketInfo, KnowledgeArticle, GeneralInsight } from '@agentcore-service-desk/shared-types';
import { TicketInsight } from './TicketInsight';
import { KnowledgeInsight } from './KnowledgeInsight';
import { Lightbulb, Sparkles } from 'lucide-react';

interface InsightsPanelProps {
  insights: InsightData[];
}

export function InsightsPanel({ insights }: InsightsPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Auto-scroll to latest insight
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [insights]);

  const renderInsight = (insight: InsightData, index: number) => {
    switch (insight.type) {
      case 'ticket':
        return <TicketInsight key={index} ticket={insight.data as TicketInfo} />;
      case 'knowledge':
        return <KnowledgeInsight key={index} article={insight.data as KnowledgeArticle} />;
      case 'general':
        return (
          <div key={index} className="bg-white border border-gray-200 rounded-lg p-4">
            <div className="flex items-start space-x-2">
              <Lightbulb className="w-5 h-5 text-gray-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-medium text-gray-900 mb-1">
                  {(insight.data as GeneralInsight).category}
                </div>
                <div className="text-sm text-gray-700">
                  {(insight.data as GeneralInsight).message}
                </div>
              </div>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="h-full flex flex-col bg-gray-50">
      <div className="px-4 py-4 border-b border-gray-200 bg-white">
        <div className="flex items-center space-x-2">
          <Sparkles className="w-5 h-5 text-primary-600" />
          <h2 className="text-lg font-semibold text-gray-900">Insights</h2>
        </div>
        <p className="text-sm text-gray-500 mt-1">AI-generated information</p>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {insights.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-400">
            <div className="text-center">
              <Sparkles className="w-12 h-12 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Waiting for insights...</p>
              <p className="text-xs mt-1">AI agents are analyzing the call</p>
            </div>
          </div>
        ) : (
          insights.map((insight, index) => renderInsight(insight, index))
        )}
      </div>
    </div>
  );
}
