# Monitoring, Logging, and Observability Implementation

This document describes the comprehensive monitoring, logging, and observability implementation for the AgentCore Service Desk system.

## Overview

The monitoring implementation provides:
- **CloudWatch Dashboards**: Visual monitoring of system metrics across all components
- **CloudWatch Alarms**: Automated alerting for critical system issues
- **Structured Logging**: Consistent, queryable logs across all Lambda functions and agents
- **Log Retention**: 90-day retention policy for compliance and troubleshooting

## CloudWatch Dashboards

### 1. Call Metrics Dashboard

**Dashboard Name**: `{environment}-call-metrics`

**Metrics Tracked**:
- Total calls over time
- Concurrent active calls
- Average call duration
- Sessions created
- Call Handler Lambda invocations and errors
- Call Handler Lambda duration (average and max)

**Use Cases**:
- Monitor call volume trends
- Identify peak usage times
- Track system capacity utilization
- Detect call handling issues

### 2. Transcription Metrics Dashboard

**Dashboard Name**: `{environment}-transcription-metrics`

**Metrics Tracked**:
- Transcription events over time
- Transcription latency (average and max)
- Transcription error rate
- Transcription Handler Lambda invocations and errors
- Transcription Handler Lambda duration (average and P99)

**Use Cases**:
- Monitor transcription service health
- Identify latency issues
- Track transcription accuracy
- Detect Amazon Transcribe service problems

### 3. Agent Metrics Dashboard

**Dashboard Name**: `{environment}-agent-metrics`

**Metrics Tracked**:
- Total agent invocations
- Agent success vs errors
- Agent response time (average and P99)
- Per-agent invocations and errors for:
  - Supervisor Agent
  - Service Desk Agent
  - Knowledgebase Agent

**Use Cases**:
- Monitor agent performance
- Identify failing agents
- Track agent response times
- Optimize agent configurations

### 4. Cost Tracking Dashboard

**Dashboard Name**: `{environment}-cost-tracking`

**Metrics Tracked**:
- Token usage over time
- API calls over time
- Total Lambda invocations (all functions)
- Daily totals for tokens, API calls, and Lambda invocations

**Use Cases**:
- Track operational costs
- Identify cost optimization opportunities
- Monitor token consumption trends
- Budget planning and forecasting

### 5. System Health Dashboard

**Dashboard Name**: `{environment}-system-health`

**Metrics Tracked**:
- System-wide errors (all components)
- Per-component error rates:
  - Call Handler
  - Transcription Handler
  - Session Manager
  - Event Router
  - Insights Publisher
  - Supervisor Agent
  - Service Desk Agent

**Use Cases**:
- Quick system health overview
- Identify problematic components
- Monitor overall system reliability
- Incident response and troubleshooting

## CloudWatch Alarms

### Critical Alarms

#### 1. Transcribe Service Errors
- **Alarm Name**: `{environment}-transcribe-service-errors`
- **Threshold**: 5 errors in 5 minutes
- **Evaluation**: 2 consecutive periods
- **Action**: SNS notification

#### 2. AgentCore Runtime Errors
- **Alarm Name**: `{environment}-agentcore-runtime-errors`
- **Threshold**: 5 errors in 5 minutes
- **Evaluation**: 2 consecutive periods
- **Action**: SNS notification

#### 3. MCP Server Unavailable
- **Alarm Name**: `{environment}-mcp-server-unavailable`
- **Threshold**: 3 consecutive failures
- **Evaluation**: 3 consecutive periods
- **Action**: SNS notification

#### 4. High End-to-End Latency
- **Alarm Name**: `{environment}-high-end-to-end-latency`
- **Threshold**: 5000ms (5 seconds)
- **Evaluation**: 2 out of 3 periods
- **Action**: SNS notification

### Lambda Function Alarms

For each Lambda function, two alarms are created:

#### Error Rate Alarm
- **Threshold**: 5% error rate
- **Evaluation**: 2 consecutive periods
- **Action**: SNS notification

#### Throttle Alarm
- **Threshold**: 5 throttles in 5 minutes
- **Evaluation**: 2 consecutive periods
- **Action**: SNS notification

### Composite Alarm

**Alarm Name**: `{environment}-system-health-critical`

Triggers when ANY of the following alarms are in ALARM state:
- Transcribe Service Errors
- AgentCore Runtime Errors
- MCP Server Unavailable
- High End-to-End Latency

**Use Case**: Single alarm for critical system health issues

## Structured Logging

### TypeScript/Lambda Functions

All Lambda functions use the `StructuredLogger` class from `packages/lambdas/src/shared/structured-logger.ts`.

**Features**:
- JSON-formatted logs for CloudWatch Logs Insights
- Consistent log structure across all functions
- Contextual logging with session IDs, connection IDs, etc.
- Metric logging for performance tracking
- Error logging with stack traces

**Usage Example**:
```typescript
import { createLogger } from '../shared/structured-logger';

const logger = createLogger({ functionName: 'my-function' });

// Info logging
logger.info('Processing request', { sessionId: '123' });

// Error logging
logger.error('Failed to process', error, { sessionId: '123' });

// Metric logging
logger.metric('Operation completed', { duration: 150, success: 1 });

// API call logging
logger.logApiCall('DynamoDB', 'PutItem', 50, true);

// Database operation logging
logger.logDatabaseOperation('PutItem', 'connections-table', 50, true, 1);
```

### Python/Agent Functions

All Python agents use the `StructuredLogger` class from `structured_logger.py`.

**Features**:
- JSON-formatted logs for CloudWatch Logs Insights
- Consistent log structure with TypeScript functions
- Agent-specific logging methods
- MCP server call logging
- Intent analysis logging

**Usage Example**:
```python
from structured_logger import create_logger

logger = create_logger({'agent_name': 'supervisor'})

# Info logging
logger.info('Processing transcription', {'session_id': '123'})

# Error logging
logger.error('Failed to invoke sub-agent', error=e, context={'session_id': '123'})

# Metric logging
logger.metric('Agent invocation completed', {'duration': 150.5, 'success': 1.0})

# Agent invocation logging
logger.log_agent_invocation('service-desk', 'query_tickets', 200.0, True)

# MCP server call logging
logger.log_mcp_server_call('halopsa', 'search_tickets', 150.0, True)

# Intent analysis logging
logger.log_intent_analysis('session-123', 'laptop issue', 'ticket_lookup', 0.95, 100.0)
```

### Log Structure

All logs follow this structure:

```json
{
  "timestamp": "2024-01-15T10:30:45.123Z",
  "level": "INFO",
  "message": "Processing request",
  "context": {
    "sessionId": "session-123",
    "connectionId": "conn-456",
    "functionName": "session-manager",
    "environment": "prod"
  },
  "metrics": {
    "duration": 150,
    "success": 1
  },
  "metadata": {
    "operation": "PutItem",
    "table": "connections"
  }
}
```

## Log Retention

All logs are retained for **90 days** to meet compliance requirements and support troubleshooting.

**Log Groups**:
- Lambda functions: `/aws/lambda/{function-name}` - 90 days
- AgentCore agents: `/aws/bedrock/agentcore/agents/{environment}` - 90 days
- CloudTrail: `/aws/cloudtrail/{environment}` - 90 days

## CloudWatch Logs Insights Queries

### Common Queries

#### 1. Find All Errors
```
fields @timestamp, level, message, context.sessionId, error.message
| filter level = "ERROR"
| sort @timestamp desc
| limit 100
```

#### 2. Track Session Performance
```
fields @timestamp, message, metrics.duration, context.sessionId
| filter context.sessionId = "session-123"
| sort @timestamp asc
```

#### 3. Monitor Agent Invocations
```
fields @timestamp, context.agentName, metrics.duration, metrics.success
| filter message like /Agent invocation/
| stats avg(metrics.duration) as avg_duration, sum(metrics.success) as successes by context.agentName
```

#### 4. Find Slow Operations
```
fields @timestamp, message, metrics.duration, context.operation
| filter metrics.duration > 1000
| sort metrics.duration desc
| limit 50
```

#### 5. Track MCP Server Calls
```
fields @timestamp, context.mcpServer, context.operation, metrics.duration, metrics.success
| filter message like /MCP server call/
| stats avg(metrics.duration) as avg_duration, sum(metrics.success) as successes by context.mcpServer
```

## Accessing Dashboards

Dashboard URLs are available as CloudFormation stack outputs:

```bash
# Get dashboard URLs
aws cloudformation describe-stacks \
  --stack-name {environment}-service-desk \
  --query 'Stacks[0].Outputs[?OutputKey==`CallMetricsDashboardUrl`].OutputValue' \
  --output text
```

Or access directly via AWS Console:
- CloudWatch → Dashboards → `{environment}-call-metrics`
- CloudWatch → Dashboards → `{environment}-transcription-metrics`
- CloudWatch → Dashboards → `{environment}-agent-metrics`
- CloudWatch → Dashboards → `{environment}-cost-tracking`
- CloudWatch → Dashboards → `{environment}-system-health`

## Alarm Notifications

### SNS Topic

All alarms publish to the SNS topic: `{environment}-service-desk-alarms`

### Email Subscriptions

Configure email addresses in `packages/infrastructure/src/config/environment.ts`:

```typescript
monitoring: {
  alarmEmails: ['ops-team@example.com', 'oncall@example.com'],
  logRetentionDays: 90,
}
```

### Alarm Actions

When an alarm triggers:
1. SNS notification sent to all subscribers
2. Email notification with alarm details
3. Alarm state visible in CloudWatch console
4. Composite alarm may trigger for critical issues

## Custom Metrics

### Publishing Custom Metrics

Use the structured logger to publish custom metrics:

```typescript
// TypeScript
logger.metric('Custom operation', {
  duration: 150,
  itemCount: 5,
  success: 1
});
```

```python
# Python
logger.metric('Custom operation', {
    'duration': 150.0,
    'item_count': 5.0,
    'success': 1.0
})
```

### Metric Namespaces

- `ServiceDesk`: General service desk metrics
- `ServiceDesk/Agents`: Agent-specific metrics
- `ServiceDesk/MCP`: MCP server metrics
- `ServiceDesk/Costs`: Cost tracking metrics

## Best Practices

1. **Always use structured logging**: Never use `console.log()` directly
2. **Include context**: Always include sessionId, connectionId, etc.
3. **Log metrics**: Track duration and success for all operations
4. **Log errors with context**: Include error details and relevant context
5. **Use appropriate log levels**: DEBUG for development, INFO for normal operations, WARN for issues, ERROR for failures
6. **Monitor dashboards regularly**: Check dashboards daily for trends
7. **Respond to alarms promptly**: Investigate and resolve alarm conditions
8. **Review logs for patterns**: Use CloudWatch Logs Insights to identify patterns
9. **Optimize based on metrics**: Use cost tracking to optimize resource usage
10. **Update alarm thresholds**: Adjust thresholds based on actual system behavior

## Troubleshooting

### High Error Rates

1. Check System Health Dashboard for affected components
2. Review error logs in CloudWatch Logs Insights
3. Check alarm history for patterns
4. Investigate specific component logs

### High Latency

1. Check Transcription Metrics Dashboard for latency spikes
2. Review Agent Metrics Dashboard for slow agents
3. Check MCP server response times
4. Investigate database operation durations

### Cost Spikes

1. Check Cost Tracking Dashboard for usage trends
2. Review token usage by agent
3. Check API call patterns
4. Optimize agent prompts and configurations

## Maintenance

### Regular Tasks

- **Daily**: Review System Health Dashboard
- **Weekly**: Check alarm history and trends
- **Monthly**: Review cost tracking and optimize
- **Quarterly**: Update alarm thresholds based on trends

### Log Retention Management

Logs are automatically deleted after 90 days. For long-term archival:
1. Export logs to S3 using CloudWatch Logs export
2. Configure S3 lifecycle policies for archival
3. Use AWS Athena for querying archived logs
