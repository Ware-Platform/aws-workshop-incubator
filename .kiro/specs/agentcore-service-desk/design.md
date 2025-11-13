# Design Document: AgentCore Service Desk System

## Overview

This design document outlines the architecture for an AWS-based service desk system that leverages Amazon Bedrock AgentCore to provide intelligent, context-aware call handling. The system integrates real-time phone transcription, multi-agent orchestration, and external service integrations (HaloPSA ticketing and Confluence knowledge base) to assist Operators in resolving Client issues efficiently.

The solution uses AWS AgentCore's modular services including Runtime for agent hosting, Memory for persistent context, Gateway for tool integration, and Identity for secure access management. The system is designed to be extensible, allowing new specialized agents to be added without modifying core orchestration logic.

## Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Client (Phone Call)                         │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        Amazon Connect                                │
│  - Phone number management                                           │
│  - Call routing                                                      │
│  - Real-time audio streaming                                         │
└────────────────┬────────────────────────────────┬────────────────────┘
                 │                                │
                 ▼                                ▼
┌────────────────────────────────┐  ┌────────────────────────────────┐
│   Amazon Transcribe             │  │   Web App (Browser UI)         │
│   - Real-time Call Analytics    │  │   - React/Next.js frontend     │
│   - Speech-to-text streaming    │  │   - WebSocket connection       │
│   - Speaker identification      │  │   - Transcription display      │
└────────────────┬────────────────┘  │   - Insights panel             │
                 │                    └────────────┬───────────────────┘
                 │                                 │
                 └─────────────┬───────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    API Gateway + Lambda                              │
│  - WebSocket API management                                          │
│  - Session management                                                │
│  - Event routing                                                     │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────────┐
│              Amazon Bedrock AgentCore - Supervisor Agent             │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │  AgentCore Runtime (Strands framework)                        │  │
│  │  - Orchestrates sub-agents                                    │  │
│  │  - Processes transcription events                             │  │
│  │  - Maintains conversation flow                                │  │
│  └───────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │  AgentCore Memory                                             │  │
│  │  - Short-term: Current call context                           │  │
│  │  - Long-term: Client history, preferences                     │  │
│  └───────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │  AgentCore Identity                                           │  │
│  │  - Secure credential management for MCP servers               │  │
│  │  - Token vault for API keys                                   │  │
│  └───────────────────────────────────────────────────────────────┘  │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
                 ┌───────────────┼───────────────┐
                 │               │               │
                 ▼               ▼               ▼
┌──────────────────────┐ ┌──────────────────┐ ┌─────────────────────┐
│  Service Desk Agent  │ │ Knowledgebase    │ │  Future Agents      │
│  (Ticket Agent)      │ │ Agent            │ │  (Extensible)       │
│                      │ │                  │ │                     │
│  AgentCore Runtime   │ │ AgentCore Runtime│ │  AgentCore Runtime  │
│  AgentCore Gateway   │ │ AgentCore Gateway│ │  AgentCore Gateway  │
└──────────┬───────────┘ └─────────┬────────┘ └──────────┬──────────┘
           │                       │                      │
           ▼                       ▼                      ▼
┌──────────────────────┐ ┌──────────────────────────────────────────┐
│  HaloPSA MCP Server  │ │  Confluence MCP Server                   │
│  - Ticket queries    │ │  - Knowledge base search                 │
│  - Client lookup     │ │  - Article retrieval                     │
│  - Status updates    │ │  - Content recommendations               │
└──────────────────────┘ └──────────────────────────────────────────┘
```

### Component Flow

1. **Call Initiation**: Client calls in → Amazon Connect receives call → Routes to Operator
2. **Transcription**: Amazon Connect streams audio → Amazon Transcribe converts to text in real-time
3. **UI Display**: Operator opens Web App → WebSocket connection established → Transcription displayed
4. **Agent Activation**: Supervisor Agent receives call metadata and transcription stream
5. **Context Building**: Supervisor Agent stores context in AgentCore Memory
6. **Sub-Agent Delegation**: Supervisor Agent delegates to Service Desk Agent and Knowledgebase Agent
7. **Data Retrieval**: Sub-agents query MCP servers (HaloPSA, Confluence) via AgentCore Gateway
8. **Insights Display**: Results sent to Web App → Displayed in insights panel for Operator

## Components and Interfaces

### 1. Amazon Connect Integration

**Purpose**: Manages incoming phone calls and provides telephony infrastructure

**Key Features**:
- Direct inward dial (DID) and toll-free numbers
- Call routing to Operators
- Real-time audio streaming to Amazon Transcribe
- Contact flow management

**Interface**:
```typescript
interface ConnectCallEvent {
  contactId: string;
  phoneNumber: string;
  timestamp: string;
  operatorId: string;
  audioStreamArn: string;
}
```

### 2. Amazon Transcribe (Real-time Call Analytics)

**Purpose**: Converts speech to text in real-time with speaker identification

**Key Features**:
- Streaming transcription with <2 second latency
- Speaker diarization (Client vs Operator)
- Call analytics (sentiment, interruptions, talk time)
- Custom vocabulary support

**Interface**:
```typescript
interface TranscriptionEvent {
  sessionId: string;
  timestamp: number;
  speaker: 'CLIENT' | 'OPERATOR';
  text: string;
  isPartial: boolean;
  confidence: number;
  sentiment?: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
}
```

### 3. Web App (Browser UI)

**Technology Stack**: React/Next.js with TypeScript, WebSocket client, TailwindCSS

**Key Features**:
- Real-time transcription display with speaker distinction
- Insights panel showing ticket information and knowledge base articles
- Call session management
- Export functionality for call summaries

**Interface Components**:
```typescript
interface WebAppState {
  session: CallSession;
  transcription: TranscriptionEvent[];
  insights: InsightData[];
  connectionStatus: 'connected' | 'disconnected' | 'connecting';
}

interface CallSession {
  sessionId: string;
  clientPhoneNumber: string;
  operatorId: string;
  startTime: string;
  status: 'active' | 'ended';
}

interface InsightData {
  type: 'ticket' | 'knowledge' | 'general';
  timestamp: string;
  data: TicketInfo | KnowledgeArticle | GeneralInsight;
}
```

### 4. API Gateway + Lambda (Backend)

**Purpose**: Manages WebSocket connections and routes events between services

**Key Components**:
- **WebSocket API**: Bidirectional communication with Web App
- **Session Manager Lambda**: Tracks active call sessions
- **Event Router Lambda**: Routes transcription events to Supervisor Agent
- **Insights Publisher Lambda**: Sends agent responses to Web App

**Interface**:
```typescript
// WebSocket message types
type WebSocketMessage = 
  | { type: 'transcription', data: TranscriptionEvent }
  | { type: 'insight', data: InsightData }
  | { type: 'session_start', data: CallSession }
  | { type: 'session_end', data: { sessionId: string } };

// Lambda event handlers
interface SessionManagerEvent {
  action: 'start' | 'end' | 'get';
  sessionId: string;
  metadata?: CallSession;
}
```

### 5. Supervisor Agent (AgentCore Runtime)

**Purpose**: Primary orchestration agent that manages call context and delegates to sub-agents

**Framework**: Strands Agents (AWS-native multi-agent orchestration framework)

**AgentCore Services Used**:
- **Runtime**: Serverless hosting with session isolation
- **Memory**: Persistent context storage (short-term and long-term)
- **Identity**: Secure credential management
- **Observability**: Tracing and monitoring

**Agent Logic (Strands Framework)**:
```python
# Pseudo-code for Supervisor Agent workflow using Strands
from strands import Agent, Task, Memory

class SupervisorAgent(Agent):
    def __init__(self, agentcore_memory, sub_agents_registry):
        super().__init__(
            name="supervisor_agent",
            memory=agentcore_memory,
            tools=sub_agents_registry
        )
        self.sub_agents = sub_agents_registry
        
    async def process_transcription(self, event: TranscriptionEvent):
        # Store in short-term memory using Strands Memory
        await self.memory.add_message(
            role="user",
            content=event.text,
            metadata={"speaker": event.speaker, "timestamp": event.timestamp}
        )
        
        # Create tasks for intent analysis and delegation
        analysis_task = Task(
            description="Analyze the transcription for client intent and required actions",
            context=event.text
        )
        
        intent = await self.execute_task(analysis_task)
        
        # Delegate to sub-agents using Strands orchestration
        tasks = []
        
        if intent.requires_ticket_lookup:
            ticket_task = Task(
                description=f"Query HaloPSA for tickets related to phone {event.session.client_phone}",
                agent=self.sub_agents['service_desk'],
                context={"phone_number": event.session.client_phone, "keywords": intent.keywords}
            )
            tasks.append(ticket_task)
            
        if intent.requires_knowledge:
            kb_task = Task(
                description=f"Search Confluence knowledge base for: {intent.keywords}",
                agent=self.sub_agents['knowledgebase'],
                context={"query": intent.keywords}
            )
            tasks.append(kb_task)
        
        # Execute tasks in parallel using Strands
        results = await self.execute_tasks_parallel(tasks)
        
        # Send insights to Web App
        for result in results:
            await self.send_insight(result.type, result.data)
        
        # Store insights in long-term memory
        await self.memory.store_long_term({
            'client_phone': event.session.client_phone,
            'issue_summary': intent.summary,
            'resolution': results[0].data.status if results else None
        })
```

**Interface**:
```typescript
interface SupervisorAgentConfig {
  memorySessionId: string;
  subAgents: SubAgentRegistry;
  outputChannel: string; // WebSocket connection ID
}

interface SubAgentRegistry {
  [agentName: string]: {
    type: string;
    capabilities: string[];
    mcpServer?: string;
    invokeFunction: (request: any) => Promise<any>;
  };
}
```

### 6. Service Desk Agent (Ticket Agent)

**Purpose**: Specialized agent for querying HaloPSA ticketing system

**AgentCore Services Used**:
- **Runtime**: Serverless hosting
- **Gateway**: MCP server integration for HaloPSA

**Capabilities**:
- Query tickets by phone number
- Query tickets by client name
- Retrieve ticket details (status, description, pending orders)
- Search for related tickets by keywords

**Interface**:
```typescript
interface ServiceDeskAgentRequest {
  action: 'query_by_phone' | 'query_by_name' | 'get_ticket_details' | 'search_tickets';
  parameters: {
    phoneNumber?: string;
    clientName?: string;
    ticketId?: string;
    keywords?: string[];
  };
}

interface TicketInfo {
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

interface OrderInfo {
  orderId: string;
  description: string;
  status: string;
  estimatedDelivery?: string;
}
```

### 7. Knowledgebase Agent

**Purpose**: Specialized agent for searching Confluence knowledge base

**AgentCore Services Used**:
- **Runtime**: Serverless hosting
- **Gateway**: MCP server integration for Confluence

**Capabilities**:
- Search articles by keywords
- Retrieve article content
- Rank results by relevance
- Filter by article type or category

**Interface**:
```typescript
interface KnowledgebaseAgentRequest {
  action: 'search' | 'get_article' | 'get_related';
  parameters: {
    query?: string;
    articleId?: string;
    category?: string;
    limit?: number;
  };
}

interface KnowledgeArticle {
  articleId: string;
  title: string;
  summary: string;
  url: string;
  category: string;
  relevanceScore: number;
  lastUpdated: string;
}
```

### 8. MCP Server Integrations

**HaloPSA MCP Server**:
- Authentication: OAuth2 with client credentials
- API Version: v3
- Required scopes: tickets:read, clients:read
- Configuration via AgentCore Identity token vault

**Confluence MCP Server**:
- Authentication: API token or OAuth2
- API Version: Cloud REST API v2
- Required scopes: read:confluence-content.all
- Configuration via AgentCore Identity token vault

## Data Models

### Call Session

```typescript
interface CallSession {
  sessionId: string;              // Unique session identifier
  contactId: string;              // Amazon Connect contact ID
  clientPhoneNumber: string;      // Client's phone number
  operatorId: string;             // Operator handling the call
  startTime: string;              // ISO 8601 timestamp
  endTime?: string;               // ISO 8601 timestamp
  status: 'active' | 'ended';
  agentCoreMemoryId: string;      // AgentCore Memory session ID
  transcriptionEvents: TranscriptionEvent[];
  insights: InsightData[];
}
```

### Agent Context (AgentCore Memory)

```typescript
interface AgentContext {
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
    resolutionHistory: {
      issue: string;
      resolution: string;
      timestamp: string;
    }[];
  };
}
```

### Sub-Agent Response

```typescript
interface SubAgentResponse {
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
```

## Error Handling

### Error Categories

1. **Telephony Errors**
   - Call disconnection
   - Audio stream interruption
   - Transcription service unavailable

2. **Agent Errors**
   - Sub-agent timeout
   - MCP server unavailable
   - AgentCore Memory service error

3. **Integration Errors**
   - HaloPSA API authentication failure
   - Confluence API rate limiting
   - Network connectivity issues

### Error Handling Strategy

```typescript
interface ErrorHandlingPolicy {
  category: string;
  retryStrategy: {
    maxRetries: number;
    backoffMultiplier: number;
    initialDelay: number;
  };
  fallbackBehavior: 'graceful_degradation' | 'fail_fast' | 'queue_for_retry';
  userNotification: boolean;
}

// Example policies
const errorPolicies: ErrorHandlingPolicy[] = [
  {
    category: 'mcp_server_unavailable',
    retryStrategy: { maxRetries: 3, backoffMultiplier: 2, initialDelay: 1000 },
    fallbackBehavior: 'graceful_degradation',
    userNotification: true
  },
  {
    category: 'transcription_service_error',
    retryStrategy: { maxRetries: 5, backoffMultiplier: 1.5, initialDelay: 500 },
    fallbackBehavior: 'queue_for_retry',
    userNotification: false
  }
];
```

### Graceful Degradation

- **Service Desk Agent unavailable**: Display message "Ticket information temporarily unavailable"
- **Knowledgebase Agent unavailable**: Continue with ticket information only
- **Transcription delay**: Buffer events and display when available
- **Memory service error**: Continue with stateless operation, log for manual review

## Testing Strategy

### Unit Testing

**Scope**: Individual components and functions

**Key Areas**:
- Supervisor Agent intent analysis logic
- Sub-agent request/response parsing
- WebSocket message serialization
- Error handling functions

**Tools**: Jest, pytest (for Python agents), AWS SAM Local

**Example Test Cases**:
```typescript
describe('SupervisorAgent', () => {
  test('should identify ticket lookup intent from transcription', () => {
    const transcription = "I have a problem with my laptop";
    const intent = agent.analyzeIntent(transcription);
    expect(intent.requires_ticket_lookup).toBe(true);
    expect(intent.keywords).toContain('laptop');
  });
  
  test('should handle MCP server timeout gracefully', async () => {
    mockMCPServer.simulateTimeout();
    const response = await agent.querySubAgent('service_desk', request);
    expect(response.success).toBe(false);
    expect(response.error.code).toBe('TIMEOUT');
  });
});
```

### Integration Testing

**Scope**: Component interactions and API integrations

**Key Areas**:
- Amazon Connect → Transcribe → Lambda flow
- Supervisor Agent → Sub-agent communication
- AgentCore Gateway → MCP server integration
- WebSocket → Web App message delivery

**Tools**: AWS SAM, LocalStack, MCP server mocks

**Example Test Scenarios**:
1. End-to-end call flow with mock transcription
2. Sub-agent delegation with mocked MCP responses
3. Memory persistence across agent invocations
4. WebSocket reconnection handling

### System Testing

**Scope**: Complete system behavior in AWS environment

**Key Areas**:
- Real phone call handling via Amazon Connect
- Live transcription accuracy and latency
- Agent orchestration performance
- UI responsiveness under load

**Tools**: AWS CloudWatch, X-Ray tracing, AgentCore Observability

**Test Scenarios**:
1. **Happy Path**: Client calls with laptop issue → Ticket found → Knowledge article suggested → Operator resolves
2. **No Ticket Found**: Client calls → No existing ticket → Agent suggests creating new ticket
3. **Multiple Issues**: Client mentions multiple problems → Agent prioritizes and retrieves relevant information
4. **Service Degradation**: MCP server unavailable → System continues with graceful degradation

### Performance Testing

**Metrics**:
- Transcription latency: <2 seconds
- Sub-agent response time: <3 seconds
- Memory retrieval latency: <500ms
- WebSocket message delivery: <100ms
- End-to-end insight display: <5 seconds from speech

**Load Testing**:
- Concurrent calls: 50-100 simultaneous sessions
- Agent invocations: 1000+ requests per minute
- Memory operations: 10,000+ reads/writes per minute

## Security Considerations

### Authentication and Authorization

- **Operator Authentication**: AWS Cognito for Web App access
- **Agent Identity**: AgentCore Identity for MCP server credentials
- **API Security**: API Gateway with IAM authorization
- **MCP Server Auth**: OAuth2 tokens stored in AgentCore Identity token vault

### Data Protection

- **Encryption in Transit**: TLS 1.3 for all communications
- **Encryption at Rest**: AWS KMS for AgentCore Memory data
- **PII Handling**: Transcriptions contain sensitive data - encrypt and apply retention policies
- **Audit Logging**: CloudTrail for all API calls, AgentCore Observability for agent actions

### Compliance

- **GDPR**: Right to deletion for call transcriptions and memory data
- **Data Retention**: Configurable retention periods (default: 90 days for transcriptions)
- **Access Controls**: Role-based access for Operators and administrators

## Deployment Architecture

### AWS Regions

- **Primary Region**: us-east-1 (or customer-preferred region)
- **Services**: Amazon Connect, Transcribe, Bedrock AgentCore, Lambda, API Gateway

### Infrastructure as Code

- **Tool**: AWS CDK (TypeScript)
- **Resources**: 
  - Amazon Connect instance
  - Lambda functions (Session Manager, Event Router, Insights Publisher)
  - API Gateway WebSocket API
  - AgentCore agent deployments
  - IAM roles and policies

### CI/CD Pipeline

1. **Source**: GitHub repository
2. **Build**: AWS CodeBuild (agent code, Lambda functions, Web App)
3. **Test**: Automated unit and integration tests
4. **Deploy**: AWS CodePipeline → CDK deploy
5. **Monitor**: CloudWatch dashboards, AgentCore Observability

## Extensibility

### Adding New Sub-Agents

The architecture supports dynamic sub-agent registration:

```typescript
// Register a new agent in Supervisor Agent configuration
const newAgent = {
  name: 'inventory_agent',
  type: 'specialized',
  capabilities: ['check_stock', 'order_parts'],
  mcpServer: 'inventory-mcp-server',
  invokeFunction: async (request) => {
    // Agent-specific logic
    return await agentCoreGateway.invoke('inventory-mcp-server', request);
  }
};

supervisorAgent.registerSubAgent(newAgent);
```

### MCP Server Integration Pattern

1. Deploy MCP server (containerized or serverless)
2. Register with AgentCore Gateway
3. Configure credentials in AgentCore Identity
4. Create specialized sub-agent
5. Register sub-agent with Supervisor Agent
6. No changes required to Supervisor Agent core logic

## Monitoring and Observability

### Key Metrics

- **Call Metrics**: Total calls, average duration, concurrent sessions
- **Transcription Metrics**: Latency, accuracy, error rate
- **Agent Metrics**: Invocations, success rate, response time, token usage
- **Sub-Agent Metrics**: Per-agent success rate, MCP server latency
- **Memory Metrics**: Read/write latency, storage utilization

### Dashboards

1. **Operator Dashboard**: Real-time call status, active sessions
2. **System Health Dashboard**: Service availability, error rates
3. **Agent Performance Dashboard**: AgentCore Observability metrics
4. **Cost Dashboard**: Token usage, API calls, compute costs

### Alerting

- **Critical**: Transcribe service unavailable, AgentCore Runtime errors
- **Warning**: MCP server slow response, high error rate
- **Info**: New agent deployed, configuration changed

## Cost Optimization

### Estimated Monthly Costs (100 calls/day, 10 min avg duration)

- **Amazon Connect**: ~$300 (telephony + usage)
- **Amazon Transcribe**: ~$400 (streaming transcription)
- **Amazon Bedrock AgentCore**: ~$500-800 (Runtime + Memory + Gateway)
- **Lambda + API Gateway**: ~$50
- **Data Transfer**: ~$50
- **Total**: ~$1,300-1,600/month

### Optimization Strategies

- Use AgentCore Memory efficiently (prune old sessions)
- Implement caching for frequent knowledge base queries
- Optimize agent prompts to reduce token usage
- Use reserved capacity for predictable workloads
