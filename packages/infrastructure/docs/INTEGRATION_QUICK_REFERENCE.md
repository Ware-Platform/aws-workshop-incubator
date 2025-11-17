# Integration Quick Reference

## Component Communication Matrix

| From | To | Method | Payload Type | Purpose |
|------|-----|--------|--------------|---------|
| Amazon Connect | Call Handler Lambda | Invoke | ConnectContactFlowEvent | Initialize session |
| Call Handler | Session Manager | Invoke (Async) | SessionManagerEvent | Create session record |
| Amazon Connect | Transcribe | Audio Stream | Audio + Metadata | Real-time transcription |
| Transcribe | Kinesis | Stream | TranscriptionEvent | Deliver transcription |
| Kinesis | Transcription Handler | Event Source | KinesisStreamEvent | Process transcription |
| Transcription Handler | WebSocket API | PostToConnection | WebSocketMessage | Real-time UI update |
| Transcription Handler | Event Router | Invoke (Async) | TranscriptionEvent[] | Agent processing |
| Event Router | Supervisor Agent | Invoke (Sync) | TranscriptionBatch | Intent analysis |
| Supervisor Agent | Service Desk Agent | Invoke (Sync) | SubAgentRequest | Query tickets |
| Supervisor Agent | Knowledgebase Agent | Invoke (Sync) | SubAgentRequest | Search articles |
| Service Desk Agent | Supervisor Agent | Response | SubAgentResponse | Return tickets |
| Supervisor Agent | Insights Publisher | Invoke (Async) | AgentResponse | Publish insight |
| Insights Publisher | WebSocket API | PostToConnection | WebSocketMessage | Deliver insight |
| WebSocket API | Web App | WebSocket | WebSocketMessage | Display to operator |

## Lambda Function Names

| Function | Environment Variable | Purpose |
|----------|---------------------|---------|
| Call Handler | - | Initialize call session |
| Session Manager | `SESSION_MANAGER_FUNCTION_NAME` | Manage WebSocket sessions |
| Transcription Handler | - | Process Transcribe events |
| Event Router | `EVENT_ROUTER_FUNCTION_NAME` | Route to Supervisor Agent |
| Supervisor Agent | `SUPERVISOR_AGENT_ID` | Orchestrate sub-agents |
| Service Desk Agent | `SERVICE_DESK_AGENT_FUNCTION_NAME` | Query HaloPSA |
| Knowledgebase Agent | `KNOWLEDGEBASE_AGENT_FUNCTION_NAME` | Search Confluence |
| Insights Publisher | `INSIGHTS_PUBLISHER_FUNCTION_NAME` | Publish to WebSocket |

## Message Formats

### TranscriptionEvent
```typescript
{
  sessionId: string;
  timestamp: number;
  speaker: 'CLIENT' | 'OPERATOR';
  text: string;
  isPartial: boolean;
  confidence: number;
  sentiment?: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
}
```

### WebSocketMessage (Transcription)
```typescript
{
  type: 'transcription';
  data: TranscriptionEvent;
}
```

### WebSocketMessage (Insight)
```typescript
{
  type: 'insight';
  data: {
    type: 'ticket' | 'knowledge' | 'general';
    timestamp: string;
    data: TicketInfo | KnowledgeArticle | GeneralInsight;
  };
}
```

### SubAgentRequest
```typescript
{
  agent_name: string;
  action: string;
  parameters: Record<string, any>;
  context: Record<string, any>;
  timeout_seconds: number;
}
```

### SubAgentResponse
```typescript
{
  agent_name: string;
  request_id: string;
  timestamp: string;
  success: boolean;
  data?: any;
  error?: {
    code: string;
    message: string;
  };
  metadata: {
    execution_time: number;
    mcp_server?: string;
  };
}
```

## DynamoDB Tables

### Connections Table
**Primary Key**: `connectionId` (String)
**GSI**: `sessionIdIndex` on `sessionId`

**Attributes**:
- `connectionId`: WebSocket connection ID
- `sessionId`: Call session ID
- `operatorId`: Operator identifier
- `connectedAt`: ISO timestamp
- `status`: 'connected' | 'disconnected'
- `ttl`: Expiration timestamp

## WebSocket Routes

| Route | Handler | Purpose |
|-------|---------|---------|
| $connect | connectHandler | Establish connection |
| $disconnect | disconnectHandler | Clean up connection |
| $default | defaultHandler | Handle messages |

### WebSocket Messages (Client → Server)

**Associate Session**:
```json
{
  "action": "associate_session",
  "sessionId": "session-123"
}
```

**Ping**:
```json
{
  "action": "ping"
}
```

### WebSocket Messages (Server → Client)

**Transcription**:
```json
{
  "type": "transcription",
  "data": { /* TranscriptionEvent */ }
}
```

**Insight**:
```json
{
  "type": "insight",
  "data": { /* InsightData */ }
}
```

**Session Start**:
```json
{
  "type": "session_start",
  "data": { /* CallSession */ }
}
```

**Session End**:
```json
{
  "type": "session_end",
  "data": {
    "sessionId": "session-123"
  }
}
```

**Pong**:
```json
{
  "type": "pong",
  "timestamp": "2024-01-01T12:00:00Z"
}
```

## Error Codes

### Lambda Errors
- `AGENT_NOT_FOUND`: Sub-agent not in registry
- `INVOCATION_ERROR`: Lambda invocation failed
- `TIMEOUT`: Operation exceeded timeout
- `UNKNOWN_ERROR`: Unexpected error

### WebSocket Errors
- `410 Gone`: Connection is stale
- `403 Forbidden`: Not authorized
- `500 Internal Server Error`: Server error

### Agent Errors
- `MCP_SERVER_UNAVAILABLE`: MCP server not responding
- `AUTHENTICATION_FAILED`: Credentials invalid
- `RATE_LIMIT_EXCEEDED`: Too many requests
- `PARSE_ERROR`: Invalid response format

## Retry Strategies

### Event Router → Supervisor Agent
- Max Retries: 3
- Backoff: Exponential (1s, 2s, 4s)
- Retryable Errors: ThrottlingException, ServiceUnavailable

### Supervisor Agent → Sub-Agents
- Max Retries: 3
- Backoff: Exponential (1s, 2s, 4s)
- Retryable Errors: ThrottlingException, ServiceUnavailable, TooManyRequestsException

### Insights Publisher → WebSocket
- Max Retries: 0 (best-effort)
- Fallback: Queue message in DynamoDB

## Timeouts

| Component | Timeout | Configurable |
|-----------|---------|--------------|
| Call Handler Lambda | 30s | Yes |
| Transcription Handler | 60s | Yes |
| Event Router | 300s | Yes |
| Supervisor Agent | 300s | Yes |
| Service Desk Agent | 60s | Yes |
| Knowledgebase Agent | 60s | Yes |
| Insights Publisher | 30s | Yes |
| Sub-Agent Invocation | 30s | Yes (SUB_AGENT_TIMEOUT_SECONDS) |

## Monitoring Metrics

### CloudWatch Metrics to Track
- Lambda invocations (all functions)
- Lambda errors (all functions)
- Lambda duration (all functions)
- Kinesis GetRecords.IteratorAgeMilliseconds
- API Gateway WebSocket connections
- API Gateway WebSocket messages
- DynamoDB read/write capacity

### Custom Metrics to Implement
- Transcription latency (speech → UI)
- Agent response time (transcription → insight)
- Sub-agent success rate
- WebSocket delivery rate
- End-to-end latency (speech → insight displayed)

## Debugging Checklist

### No Transcription in UI
1. ✓ Check Connect contact flow is invoking Call Handler
2. ✓ Verify Transcribe streaming is enabled
3. ✓ Check Kinesis stream is receiving events
4. ✓ Verify Transcription Handler is processing events
5. ✓ Check WebSocket connection is active
6. ✓ Verify session association message was sent

### No Insights in UI
1. ✓ Check Event Router is receiving events
2. ✓ Verify Supervisor Agent is being invoked
3. ✓ Check Supervisor Agent logs for intent analysis
4. ✓ Verify sub-agent invocation
5. ✓ Check sub-agent response
6. ✓ Verify Insights Publisher is invoked
7. ✓ Check WebSocket message delivery

### Sub-Agent Failures
1. ✓ Check sub-agent Lambda logs
2. ✓ Verify MCP server is accessible
3. ✓ Check AgentCore Gateway configuration
4. ✓ Verify AgentCore Identity credentials
5. ✓ Check network connectivity
6. ✓ Verify IAM permissions

## Performance Targets

| Metric | Target | Critical Threshold |
|--------|--------|-------------------|
| Transcription Latency | <2s | >5s |
| Agent Response Time | <3s | >10s |
| Sub-Agent Response | <3s | >10s |
| WebSocket Delivery | <100ms | >500ms |
| End-to-End Latency | <5s | >15s |
| Concurrent Sessions | 50+ | N/A |
| Agent Success Rate | >95% | <80% |

## Cost Optimization Tips

1. **Transcribe**: Use custom vocabulary to improve accuracy and reduce retries
2. **Lambda**: Right-size memory allocation based on actual usage
3. **DynamoDB**: Use on-demand billing for variable workloads
4. **AgentCore Memory**: Implement aggressive pruning of old sessions
5. **Bedrock**: Optimize prompts to reduce token usage
6. **API Gateway**: Use WebSocket compression
7. **CloudWatch**: Set appropriate log retention periods

## Security Checklist

- [ ] Enable encryption at rest for DynamoDB
- [ ] Enable encryption in transit (TLS 1.3)
- [ ] Configure IAM least privilege policies
- [ ] Enable CloudTrail for audit logging
- [ ] Implement API Gateway throttling
- [ ] Configure VPC endpoints for AWS services
- [ ] Enable AWS WAF for API Gateway
- [ ] Implement Cognito authentication for Web App
- [ ] Rotate AgentCore Identity credentials regularly
- [ ] Enable GuardDuty for threat detection
