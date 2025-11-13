// Core data models and interfaces for AgentCore Service Desk

// Call Session interfaces
export interface CallSession {
  sessionId: string;
  contactId: string;
  clientPhoneNumber: string;
  operatorId: string;
  startTime: string;
  endTime?: string;
  status: 'active' | 'ended';
  agentCoreMemoryId: string;
  transcriptionEvents: TranscriptionEvent[];
  insights: InsightData[];
}

// Transcription interfaces
export interface TranscriptionEvent {
  sessionId: string;
  timestamp: number;
  speaker: 'CLIENT' | 'OPERATOR';
  text: string;
  isPartial: boolean;
  confidence: number;
  sentiment?: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
}

// Insight interfaces
export interface InsightData {
  type: 'ticket' | 'knowledge' | 'general';
  timestamp: string;
  data: TicketInfo | KnowledgeArticle | GeneralInsight;
}

export interface TicketInfo {
  ticketId: string;
  clientName: string;
  phoneNumber: string;
  issueDescription: string;
  status: 'open' | 'in_progress' | 'pending' | 'resolved';
  priority: 'low' | 'medium' | 'high' | 'critical';
  assignedTo?: string;
  pendingOrders?: OrderInfo[];
  createdAt: string;
  updatedAt: string;
}

export interface OrderInfo {
  orderId: string;
  description: string;
  status: string;
  estimatedDelivery?: string;
}

export interface KnowledgeArticle {
  articleId: string;
  title: string;
  summary: string;
  url: string;
  category: string;
  relevanceScore: number;
  lastUpdated: string;
}

export interface GeneralInsight {
  message: string;
  category: string;
  metadata?: Record<string, any>;
}

// Agent interfaces
export interface AgentContext {
  sessionId: string;
  shortTermMemory: {
    recentTranscription: TranscriptionEvent[];
    currentIntent: string;
    activeTopics: string[];
    mentionedIssues: string[];
  };
  longTermMemory: {
    clientProfile: {
      phoneNumber: string;
      name?: string;
      preferredLanguage?: string;
      previousIssues: string[];
      preferences: Record<string, any>;
    };
    historicalTickets: TicketInfo[];
    resolutionHistory: Array<{
      issue: string;
      resolution: string;
      timestamp: string;
    }>;
  };
}

export interface SubAgentResponse {
  agentName: string;
  requestId: string;
  timestamp: string;
  success: boolean;
  data?: any;
  error?: {
    code: string;
    message: string;
  };
  metadata: {
    executionTime: number;
    mcpServer?: string;
  };
}

// WebSocket message types
export type WebSocketMessage =
  | { type: 'transcription'; data: TranscriptionEvent }
  | { type: 'insight'; data: InsightData }
  | { type: 'session_start'; data: CallSession }
  | { type: 'session_end'; data: { sessionId: string } };

// Lambda event interfaces
export interface SessionManagerEvent {
  action: 'start' | 'end' | 'get';
  sessionId: string;
  metadata?: CallSession;
}

export interface ConnectCallEvent {
  contactId: string;
  phoneNumber: string;
  timestamp: string;
  operatorId: string;
  audioStreamArn: string;
}

// Service Desk Agent interfaces
export interface ServiceDeskAgentRequest {
  action: 'query_by_phone' | 'query_by_name' | 'get_ticket_details' | 'search_tickets';
  parameters: {
    phoneNumber?: string;
    clientName?: string;
    ticketId?: string;
    keywords?: string[];
  };
}

// Knowledgebase Agent interfaces
export interface KnowledgebaseAgentRequest {
  action: 'search' | 'get_article' | 'get_related';
  parameters: {
    query?: string;
    articleId?: string;
    category?: string;
    limit?: number;
  };
}
