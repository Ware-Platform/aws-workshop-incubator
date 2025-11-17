# End-to-End Integration Documentation

## Overview

This document describes the complete end-to-end integration flow for the AgentCore Service Desk system, from incoming phone call to real-time insights displayed in the Web App.

## Architecture Flow

```
Phone Call → Amazon Connect → Transcribe → Lambda Functions → Supervisor Agent → Sub-Agents → WebSocket → Web App
```

## Detailed Flow

### 1. Call Initiation (Amazon Connect → Call Handler Lambda)

**Trigger**: Client calls the service desk phone number

**Components**:
- Amazon Connect instance receives the call
- Contact flow invokes Call Handler Lambda

**Call Handler Lambda** (`packages/lambdas/src/call-handler/index.ts`):
- Generates unique session ID: `session-{contactId}-{timestamp}`
- Extracts call metadata (customer phone, operator ID, contact ID)
- Invokes Session Manager Lambda to initialize session
- Returns session metadata to contact flow
- Contact flow sets attributes for Transcribe streaming

**Output**: Session initialized with metadata passed to Transcribe

---

### 2. Audio Streaming (Amazon Connect → Transcribe)

**Trigger**: Contact flow starts media streaming

**Components**:
- Amazon Connect streams audio to Amazon Transcribe
- Transcribe Call Analytics processes audio in real-time
- Session metadata (sessionId, contactId, etc.) attached to stream

**Transcribe Configuration**:
- Speaker diarization enabled (CLIENT vs OPERATOR)
- Custom vocabulary for technical terms
- Sentiment analysis enabled
- Streaming output to Kinesis Data Stream

**Output**: Real-time transcription events sent to Kinesis

---

### 3. Transcription Processing (Transcribe → Transcription Handler Lambda)

**Trigger**: Kinesis Data Stream receives transcription events

**Transcription Handler Lambda** (`packages/lambdas/src/transcription-handler/index.ts`):
- Reads transcription events from Kinesis
- Parses Transcribe output format
- Creates `TranscriptionEvent` objects with:
  - sessionId
  - timestamp
  - speaker (CLIENT or OPERATOR)
  - text
  - isPartial flag
  - confidence score
  - sentiment

**Dual Output**:
1. **WebSocket API**: Sends ALL events (including partial) for real-time UI updates
2. **Event Router Lambda**: Sends only FINAL transcriptions for agent processing

**Output**: Transcriptions routed to both UI and agents

---

### 4. Event Routing (Transcription Handler → Event Router → Supervisor Agent)

**Trigger**: Event Router Lambda receives final transcription events

**Event Router Lambda** (`packages/lambdas/src/event-router/index.ts`):
- Groups events by session ID
- Implements batching logic (batch size: 5 events)
- Sends batches to Supervisor Agent Lambda
- Implements retry logic with exponential backoff

**Batch Format**:
```json
{
  "action": "process_transcription_batch",
  "sessionId": "session-123",
  "events": [
    {
      "sessionId": "session-123",
      "timestamp": 1234567890,
      "speaker": "CLIENT",
      "text": "I have a problem with my laptop",
      "isPartial": false,
      "confidence": 0.95,
      "sentiment": "NEUTRAL"
    }
  ]
}
```

**Output**: Transcription batches sent to Supervisor Agent

---

### 5. Intent Analysis (Supervisor Agent)

**Trigger**: Supervisor Agent receives transcription batch

**Supervisor Agent** (`packages/agents/src/supervisor-agent/python/src/supervisor_agent/agent.py`):
- Loads or creates AgentContext for session
- Processes each transcription event
- Analyzes CLIENT speech for intent:
  - Requires ticket lookup?
  - Requires knowledge base search?
  - Extract keywords
  - Determine priority
- Updates AgentContext with intent and keywords
- Stores context in AgentCore Memory

**Intent Analysis**:
- Keyword-based for first few messages
- LLM-based (Claude) after 5+ messages
- Detects: ticket lookup needs, knowledge searches, issue keywords

**Output**: Intent determined, ready for sub-agent delegation

---

### 6. Sub-Agent Delegation (Supervisor Agent → Sub-Agents)

**Trigger**: Intent requires specialized information

**Supervisor Agent Delegation Logic**:
- Checks sub-agent registry for capabilities
- Creates `SubAgentRequest` objects
- Invokes sub-agents in parallel

**Service Desk Agent** (`packages/agents/src/service-desk-agent/python/src/service_desk_agent/agent.py`):
- Receives request with action: `query_by_phone`
- Queries HaloPSA MCP Server
- Returns ticket information:
  - Ticket ID, status, priority
  - Issue description
  - Pending orders
  - Assigned operator

**Knowledgebase Agent** (when implemented):
- Receives request with action: `search`
- Queries Confluence MCP Server
- Returns relevant articles:
  - Article title, summary, URL
  - Relevance score
  - Category

**Sub-Agent Response Format**:
```json
{
  "success": true,
  "request_id": "req-123",
  "timestamp": "2024-01-01T12:00:00Z",
  "tickets": [
    {
      "ticketId": "T-12345",
      "clientName": "John Doe",
      "phoneNumber": "+1234567890",
      "issueDescription": "Laptop not connecting to WiFi",
      "status": "open",
      "priority": "high",
      "assignedTo": "Tech Support",
      "createdAt": "2024-01-01T10:00:00Z",
      "updatedAt": "2024-01-01T11:00:00Z"
    }
  ],
  "metadata": {
    "execution_time": 1.2,
    "mcp_server": "halopsa-mcp-server"
  }
}
```

**Output**: Sub-agent responses with ticket/knowledge data

---

### 7. Insight Publishing (Supervisor Agent → Insights Publisher → WebSocket)

**Trigger**: Sub-agent returns successful response

**Supervisor Agent**:
- Creates `InsightData` object
- Determines insight type (ticket, knowledge, general)
- Invokes Insights Publisher Lambda asynchronously

**Insights Publisher Lambda** (`packages/lambdas/src/insights-publisher/index.ts`):
- Receives agent response
- Formats insight for Web App display
- Queries DynamoDB for active WebSocket connection
- Publishes to WebSocket API

**Insight Format**:
```json
{
  "type": "insight",
  "data": {
    "type": "ticket",
    "timestamp": "2024-01-01T12:00:00Z",
    "data": {
      "ticketId": "T-12345",
      "status": "open",
      "priority": "high",
      "issueDescription": "Laptop not connecting to WiFi"
    }
  }
}
```

**Fallback**: If no active connection, message is queued in DynamoDB

**Output**: Insight delivered to Web App via WebSocket

---

### 8. Web App Display

**Trigger**: WebSocket receives message

**Web App** (`packages/web-app/src/components/`):
- Maintains WebSocket connection
- Receives two types of messages:
  1. **Transcription**: Real-time speech-to-text
  2. **Insight**: Agent-generated information

**UI Components**:
- **TranscriptionPanel**: Displays live transcription with speaker distinction
- **InsightsPanel**: Shows ticket information and knowledge articles
- **TicketInsight**: Renders ticket details
- **KnowledgeInsight**: Renders article suggestions

**Output**: Operator sees real-time transcription and contextual insights

---

## Session Lifecycle

### Session Start
1. Call Handler Lambda creates session
2. Session Manager Lambda stores session in DynamoDB
3. Supervisor Agent creates AgentCore Memory session
4. Web App connects to WebSocket with session ID

### Active Session
1. Transcriptions flow continuously
2. Supervisor Agent analyzes and delegates
3. Sub-agents query external systems
4. Insights published to Web App
5. Context maintained in AgentCore Memory

### Session End
1. Call ends in Amazon Connect
2. Session Manager Lambda marks session as ended
3. Supervisor Agent persists to long-term memory
4. Web App displays call summary
5. Export functionality available

---

## Configuration Requirements

### Environment Variables

**Call Handler Lambda**:
- `SESSION_MANAGER_FUNCTION_NAME`: Session Manager Lambda function name
- `WEBSOCKET_API_ENDPOINT`: WebSocket API endpoint URL

**Transcription Handler Lambda**:
- `EVENT_ROUTER_FUNCTION_NAME`: Event Router Lambda function name
- `WEBSOCKET_API_ENDPOINT`: WebSocket API endpoint URL
- `CONNECTIONS_TABLE_NAME`: DynamoDB connections table name

**Event Router Lambda**:
- `SUPERVISOR_AGENT_ID`: Supervisor Agent Lambda function name
- `BATCH_SIZE`: Number of events per batch (default: 5)
- `MAX_RETRIES`: Maximum retry attempts (default: 3)

**Supervisor Agent Lambda**:
- `AGENTCORE_MEMORY_ENDPOINT`: AgentCore Memory service endpoint
- `AGENTCORE_GATEWAY_ENDPOINT`: AgentCore Gateway service endpoint
- `AGENTCORE_IDENTITY_ENDPOINT`: AgentCore Identity service endpoint
- `AGENTCORE_RUNTIME_ENDPOINT`: AgentCore Runtime service endpoint
- `INSIGHTS_PUBLISHER_FUNCTION_NAME`: Insights Publisher Lambda function name
- `SERVICE_DESK_AGENT_FUNCTION_NAME`: Service Desk Agent Lambda function name
- `KNOWLEDGEBASE_AGENT_FUNCTION_NAME`: Knowledgebase Agent Lambda function name

**Service Desk Agent Lambda**:
- `AGENTCORE_GATEWAY_ENDPOINT`: AgentCore Gateway service endpoint
- `AGENTCORE_IDENTITY_ENDPOINT`: AgentCore Identity service endpoint
- `HALOPSA_MCP_SERVER_NAME`: HaloPSA MCP server name

**Insights Publisher Lambda**:
- `CONNECTIONS_TABLE_NAME`: DynamoDB connections table name
- `WEBSOCKET_API_ENDPOINT`: WebSocket API endpoint URL

---

## Data Flow Diagram

```
┌─────────────┐
│   Client    │
│ (Phone Call)│
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│              Amazon Connect                              │
│  - Receives call                                         │
│  - Invokes Call Handler Lambda                          │
│  - Starts media streaming to Transcribe                 │
└──────┬──────────────────────────────────────────────────┘
       │
       ├─────────────────────────────────────┐
       │                                     │
       ▼                                     ▼
┌─────────────────┐              ┌──────────────────────┐
│ Call Handler    │              │ Amazon Transcribe    │
│ Lambda          │              │ Call Analytics       │
│                 │              │                      │
│ - Create session│              │ - Real-time STT      │
│ - Initialize    │              │ - Speaker diarization│
│   Session Mgr   │              │ - Sentiment analysis │
└─────────────────┘              └──────┬───────────────┘
                                        │
                                        ▼
                                 ┌──────────────────┐
                                 │ Kinesis Stream   │
                                 └──────┬───────────┘
                                        │
                                        ▼
                          ┌─────────────────────────────┐
                          │ Transcription Handler Lambda│
                          │                             │
                          │ - Parse transcription       │
                          │ - Dual routing:             │
                          │   1. WebSocket (all events) │
                          │   2. Event Router (final)   │
                          └─────┬───────────────────┬───┘
                                │                   │
                    ┌───────────┘                   └──────────┐
                    │                                          │
                    ▼                                          ▼
         ┌──────────────────┐                    ┌────────────────────┐
         │ WebSocket API    │                    │ Event Router Lambda│
         │                  │                    │                    │
         │ - Real-time UI   │                    │ - Batch events     │
         │   updates        │                    │ - Invoke Supervisor│
         └────────┬─────────┘                    └─────────┬──────────┘
                  │                                        │
                  │                                        ▼
                  │                          ┌──────────────────────────┐
                  │                          │ Supervisor Agent Lambda  │
                  │                          │                          │
                  │                          │ - Analyze intent         │
                  │                          │ - Delegate to sub-agents │
                  │                          │ - Maintain context       │
                  │                          └─────┬────────────────────┘
                  │                                │
                  │                    ┌───────────┴───────────┐
                  │                    │                       │
                  │                    ▼                       ▼
                  │          ┌──────────────────┐   ┌──────────────────┐
                  │          │ Service Desk     │   │ Knowledgebase    │
                  │          │ Agent Lambda     │   │ Agent Lambda     │
                  │          │                  │   │                  │
                  │          │ - Query HaloPSA  │   │ - Search         │
                  │          │ - Return tickets │   │   Confluence     │
                  │          └────────┬─────────┘   └────────┬─────────┘
                  │                   │                      │
                  │                   └──────────┬───────────┘
                  │                              │
                  │                              ▼
                  │                   ┌──────────────────────┐
                  │                   │ Insights Publisher   │
                  │                   │ Lambda               │
                  │                   │                      │
                  │                   │ - Format insights    │
                  │                   │ - Publish to WS      │
                  │                   └──────────┬───────────┘
                  │                              │
                  └──────────────────────────────┘
                                 │
                                 ▼
                          ┌──────────────┐
                          │   Web App    │
                          │              │
                          │ - Display    │
                          │   transcripts│
                          │ - Show       │
                          │   insights   │
                          └──────────────┘
```

---

## Error Handling

### Transcription Errors
- **Kinesis read failure**: Lambda retries automatically
- **Parse error**: Skip malformed event, continue processing
- **WebSocket delivery failure**: Best-effort, log and continue

### Agent Errors
- **Sub-agent timeout**: Return error insight to Web App
- **MCP server unavailable**: Graceful degradation, notify operator
- **Memory service error**: Continue with stateless operation

### WebSocket Errors
- **Connection stale (410)**: Queue message for later delivery
- **Connection not found**: Queue message, will be delivered on reconnect
- **API Gateway error**: Retry with exponential backoff

---

## Testing

### Unit Testing
- Test individual Lambda functions with mock events
- Test agent logic with mock sub-agent responses
- Test WebSocket message formatting

### Integration Testing
1. **Transcription Flow**: Kinesis → Transcription Handler → Event Router → Supervisor Agent
2. **Sub-Agent Flow**: Supervisor Agent → Service Desk Agent → Response
3. **WebSocket Flow**: Insights Publisher → WebSocket API → Web App

### End-to-End Testing
1. Place test call to Amazon Connect number
2. Verify transcription appears in Web App
3. Mention keywords (e.g., "laptop problem")
4. Verify ticket lookup triggered
5. Verify insights displayed in Web App
6. End call and verify summary

---

## Monitoring

### Key Metrics
- **Call Volume**: Total calls per hour/day
- **Transcription Latency**: Time from speech to UI display
- **Agent Response Time**: Time from transcription to insight
- **Sub-Agent Success Rate**: Percentage of successful sub-agent calls
- **WebSocket Delivery Rate**: Percentage of messages delivered

### CloudWatch Dashboards
- Call metrics (duration, concurrent sessions)
- Transcription metrics (latency, error rate)
- Agent metrics (invocations, success rate, response time)
- Cost tracking (token usage, API calls)

### Alarms
- Transcribe service errors
- AgentCore Runtime errors
- MCP server unavailability
- High latency (>5 seconds end-to-end)

---

## Deployment

### Prerequisites
1. Amazon Connect instance configured
2. AgentCore services deployed (Memory, Gateway, Identity, Runtime)
3. MCP servers deployed (HaloPSA, Confluence)
4. DynamoDB tables created
5. Lambda functions deployed
6. WebSocket API deployed
7. Web App deployed

### Deployment Order
1. Deploy infrastructure (CDK stacks)
2. Deploy Lambda functions
3. Deploy agents (Supervisor, Service Desk, Knowledgebase)
4. Configure Amazon Connect contact flow
5. Deploy Web App
6. Test end-to-end flow

---

## Troubleshooting

### No transcription appearing
- Check Transcribe streaming is enabled in contact flow
- Verify Kinesis stream is receiving events
- Check Transcription Handler Lambda logs
- Verify WebSocket connection is active

### No insights appearing
- Check Event Router Lambda logs
- Verify Supervisor Agent is receiving events
- Check sub-agent Lambda logs
- Verify Insights Publisher is sending to WebSocket

### Sub-agent errors
- Check MCP server availability
- Verify AgentCore Gateway configuration
- Check AgentCore Identity credentials
- Review sub-agent Lambda logs

### WebSocket connection issues
- Verify Web App is connecting with correct URL
- Check session association message is sent
- Verify DynamoDB connection record exists
- Check API Gateway WebSocket logs

---

## Future Enhancements

1. **Knowledgebase Agent**: Complete implementation for Confluence integration
2. **Additional Sub-Agents**: Inventory, scheduling, escalation agents
3. **Advanced Intent Analysis**: Multi-turn conversation understanding
4. **Proactive Suggestions**: Predict operator needs before asked
5. **Call Analytics**: Post-call analysis and reporting
6. **Multi-Language Support**: Transcription and analysis in multiple languages
7. **Voice Biometrics**: Client identification via voice
8. **Automated Actions**: Create tickets, schedule callbacks automatically
