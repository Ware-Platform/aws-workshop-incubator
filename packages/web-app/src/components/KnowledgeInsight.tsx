'use client';

import type { KnowledgeArticle } from '@agentcore-service-desk/shared-types';
import { BookOpen, ExternalLink, Star } from 'lucide-react';

interface KnowledgeInsightProps {
  article: KnowledgeArticle;
}

export function KnowledgeInsight({ article }: KnowledgeInsightProps) {
  return (
    <div className="bg-white border border-green-200 rounded-lg p-4 space-y-3">
      <div className="flex items-start justify-between">
        <div className="flex items-center space-x-2 flex-1">
          <BookOpen className="w-5 h-5 text-green-600 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-gray-900 line-clamp-2">
              {article.title}
            </div>
            <div className="text-xs text-gray-500 mt-1">{article.category}</div>
          </div>
        </div>
      </div>

      <div className="text-sm text-gray-700">
        <p className="line-clamp-3">{article.summary}</p>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-gray-200">
        <div className="flex items-center space-x-1 text-xs text-gray-500">
          <Star className="w-3 h-3 text-yellow-500 fill-yellow-500" />
          <span>Relevance: {Math.round(article.relevanceScore * 100)}%</span>
        </div>
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center space-x-1 text-xs text-green-600 hover:text-green-700 font-medium"
        >
          <span>View Article</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      <div className="text-xs text-gray-400">
        Updated: {new Date(article.lastUpdated).toLocaleDateString()}
      </div>
    </div>
  );
}
