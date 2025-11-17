# Monitoring Quick Reference Guide

## Dashboard URLs

Access dashboards via CloudFormation outputs or directly:

```bash
# Get all dashboard URLs
aws cloudformation describe-stacks \
  --stack-name {environment}-service-desk \
  --query 'Stacks[0].Outputs[?contains(OutputKey, `Dashboard`)].{Dashboard:OutputKey,URL:OutputValue}' \
  --output table
```

## Common CloudWatch Logs Insights Queries

### Find All Errors (Last Hour)
```
fields @timestamp, level, message, context.sessionId, error.message
| filter level = "ERROR"
| sort @timestamp desc
| limit 100
```

### Track Specific Session
```
fields @timestamp, message, metrics.duration, context.sessionId
| filter context.sessionId = "YOUR_SESSION_ID"
| sort @timestamp asc
```

### Monitor Agent Performance
```
fields @timestamp, context.agentName, metrics.duration, metrics.success
| filter message like /Agent invocation/
| stats avg(metrics.duration) as avg_duration, sum(metrics.success) as successes by context.agentName
```

### Find Slow Operations (>1 second)
```
fields @timestamp, message, metrics.duration, context.operation
| filter metrics.duration > 1000
| sort metrics.duration desc
| limit 50
```

### MCP Server Health
```
fields @timestamp, context.mcpServer, context.operation, metrics.duration, metrics.success
| filter message like /MCP server call/
| stats avg(metrics.duration) as avg_duration, sum(metrics.success) as successes, sum(1-metrics.success) as failures by context.mcpServer
```

### Error Rate by Component
```
fields @timestamp, context.functionName, level
| filter level = "ERROR"
| stats count() as error_count by context.functionName
| sort error_count desc
```

## Alarm States

Check alarm status:
```bash
# List all alarms
aws cloudwatch describe-alarms \
  --alarm-name-prefix {environment}- \
  --query 'MetricAlarms[*].[AlarmName,StateValue,StateReason]' \
  --output table

# Check specific alarm
aws cloudwatch describe-alarms \
  --alarm-names {environment}-system-health-critical \
  --output table
```

## Structured Logging Examples

### TypeScript/Lambda
```typescript
import { createLogger } from '../shared/structured-logger';

const logger = createLogger({ functionName: 'my-function' });

// Basic logging
logger.info('Processing started', { sessionId: '123' });
logger.warn('Retry attempt', { attempt: 2 });
logger.error('Operation failed', error, { sessionId: '123' });

// Metric logging
logger.metric('Operation completed', {
  duration: 150,
  itemCount: 5,
  success: 1
});

// Specialized logging
logger.logApiCall('DynamoDB', 'PutItem', 50, true);
logger.logDatabaseOperation('PutItem', 'connections', 50, true, 1);
logger.logAgentInvocation('service-desk', 'query', 200, true);
```

### Python/Agent
```python
from structured_logger import create_logger

logger = create_logger({'agent_name': 'supervisor'})

# Basic logging
logger.info('Processing started', {'session_id': '123'})
logger.warn('Retry attempt', {'attempt': 2})
logger.error('Operation failed', error=e, context={'session_id': '123'})

# Metric logging
logger.metric('Operation completed', {
    'duration': 150.0,
    'item_count': 5.0,
    'success': 1.0
})

# Specialized logging
logger.log_agent_invocation('service-desk', 'query', 200.0, True)
logger.log_mcp_server_call('halopsa', 'search', 150.0, True)
logger.log_intent_analysis('session-123', 'text', 'intent', 0.95, 100.0)
```

## Metric Namespaces

- `ServiceDesk` - General metrics (calls, sessions, latency)
- `ServiceDesk/Agents` - Agent-specific metrics
- `ServiceDesk/MCP` - MCP server metrics
- `ServiceDesk/Costs` - Cost tracking metrics

## Alarm Thresholds

| Alarm | Threshold | Evaluation |
|-------|-----------|------------|
| Transcribe Errors | 5 errors / 5 min | 2 periods |
| AgentCore Errors | 5 errors / 5 min | 2 periods |
| MCP Unavailable | 3 consecutive failures | 3 periods |
| High Latency | 5000ms | 2 of 3 periods |
| Lambda Error Rate | 5% | 2 periods |
| Lambda Throttles | 5 / 5 min | 2 periods |

## Troubleshooting Checklist

### High Error Rate
1. Check System Health Dashboard
2. Run error query in Logs Insights
3. Check specific component logs
4. Review recent deployments
5. Check MCP server availability

### High Latency
1. Check Transcription Metrics Dashboard
2. Check Agent Metrics Dashboard
3. Run slow operations query
4. Check MCP server response times
5. Review database operation durations

### Cost Spike
1. Check Cost Tracking Dashboard
2. Review token usage trends
3. Check API call patterns
4. Review agent configurations
5. Optimize prompts if needed

## Emergency Contacts

Configure in environment config:
```typescript
monitoring: {
  alarmEmails: [
    'ops-team@example.com',
    'oncall@example.com'
  ]
}
```

## Regular Maintenance

- **Daily**: Check System Health Dashboard
- **Weekly**: Review alarm history
- **Monthly**: Analyze cost trends
- **Quarterly**: Update alarm thresholds
