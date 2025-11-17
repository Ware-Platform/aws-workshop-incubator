# Knowledgebase Agent Deployment Guide

This guide covers the deployment of the Knowledgebase Agent to AWS AgentCore Runtime.

## Prerequisites

- AWS CLI configured with appropriate credentials
- AWS CDK CLI installed (`npm install -g aws-cdk`)
- Python 3.11 or later
- Node.js 20.x or later
- Confluence MCP Server deployed and accessible

## Architecture

The Knowledgebase Agent is deployed as:
- **Lambda Function**: Python 3.11 runtime hosting the agent code
- **AgentCore Runtime**: Serverless agent execution environment
- **AgentCore Gateway**: Integration with Confluence MCP Server
- **AgentCore Identity**: Secure credential management for Confluence API

## Deployment Steps

### 1. Configure Confluence MCP Server

Before deploying the agent, ensure the Confluence MCP Server is configured:

```bash
# Set environment variables for MCP server endpoint
export CONFLUENCE_MCP_ENDPOINT="https://your-confluence-mcp-server.example.com"
```

### 2. Store Confluence Credentials in AgentCore Identity

The agent retrieves Confluence API credentials from AgentCore Identity token vault:

```bash
# Store Confluence API token
aws agentcore put-token \
  --vault-name confluence \
  --token-type api_key \
  --token-value "your-confluence-api-token"
```

### 3. Deploy Infrastructure with CDK

The Knowledgebase Agent is deployed as part of the Service Desk Stack:

```bash
cd packages/infrastructure

# Install dependencies
npm install

# Build the project
npm run build

# Deploy the stack
npm run cdk deploy ServiceDeskStack
```

### 4. Verify Deployment

After deployment, verify the agent is working:

```bash
# Get the Lambda function ARN from CloudFormation outputs
aws cloudformation describe-stacks \
  --stack-name ServiceDeskStack \
  --query 'Stacks[0].Outputs[?OutputKey==`KnowledgebaseAgentFunctionArn`].OutputValue' \
  --output text

# Test invoke the agent
aws lambda invoke \
  --function-name knowledgebase-agent \
  --payload '{"action":"search","parameters":{"query":"password reset"}}' \
  response.json

# Check the response
cat response.json
```

## Configuration

### Environment Variables

The agent is configured via environment variables set by CDK:

- `AGENT_NAME`: Agent identifier (knowledgebase-agent)
- `AGENT_VERSION`: Agent version (1.0.0)
- `AGENTCORE_GATEWAY_ENDPOINT`: AgentCore Gateway endpoint
- `AGENTCORE_IDENTITY_ENDPOINT`: AgentCore Identity endpoint
- `AGENTCORE_RUNTIME_ENDPOINT`: AgentCore Runtime endpoint
- `AWS_REGION`: AWS region for AgentCore services
- `CONFLUENCE_MCP_SERVER_NAME`: Name of Confluence MCP server
- `CONFLUENCE_TIMEOUT_SECONDS`: Timeout for Confluence API calls (default: 30)
- `CONFLUENCE_MAX_RETRIES`: Maximum retries for failed calls (default: 3)
- `CONFLUENCE_RATE_LIMIT`: API calls per second (default: 10)
- `CONFLUENCE_MAX_RESULTS`: Maximum articles to return (default: 5)
- `LOG_LEVEL`: Logging level (INFO, DEBUG, WARNING, ERROR)
- `RESPONSE_TIMEOUT_SECONDS`: Agent response timeout (default: 30)

### Agent Configuration File

The agent loads additional configuration from `config/agent-config.json`:

```json
{
  "agent_name": "knowledgebase-agent",
  "agent_version": "1.0.0",
  "agentcore": {
    "gateway_endpoint": "${AGENTCORE_GATEWAY_ENDPOINT}",
    "identity_endpoint": "${AGENTCORE_IDENTITY_ENDPOINT}",
    "runtime_endpoint": "${AGENTCORE_RUNTIME_ENDPOINT}",
    "region": "${AWS_REGION}"
  },
  "confluence": {
    "mcp_server_name": "confluence-mcp-server",
    "timeout_seconds": 30,
    "max_retries": 3,
    "rate_limit_per_second": 10,
    "max_results": 5
  },
  "log_level": "INFO",
  "response_timeout_seconds": 30
}
```

## Integration with Supervisor Agent

The Knowledgebase Agent is automatically registered with the Supervisor Agent via `config/sub-agents.json`:

```json
{
  "name": "knowledgebase-agent",
  "type": "specialized",
  "capabilities": [
    "search",
    "get_article",
    "get_related"
  ],
  "mcp_server": "confluence-mcp-server",
  "description": "Searches Confluence knowledge base for relevant articles and solutions",
  "enabled": true
}
```

The Supervisor Agent will automatically invoke the Knowledgebase Agent when:
- Issue keywords are detected in call transcription
- Knowledge base search is needed
- Related articles are requested

## Monitoring

### CloudWatch Metrics

The agent publishes metrics to CloudWatch:
- Invocations
- Errors
- Duration
- Throttles

### CloudWatch Logs

Agent logs are available in CloudWatch Logs:
```bash
aws logs tail /aws/lambda/knowledgebase-agent --follow
```

### AgentCore Observability

Agent-specific metrics are available via AgentCore Observability:
- Search requests per minute
- Average response time
- Success/failure rate
- MCP server latency
- Token usage

### Dashboards

The agent is included in the Service Desk monitoring dashboard:
- Agent invocation metrics
- Error rates and types
- Response time distribution
- MCP server health

### Alarms

CloudWatch alarms are configured for:
- High error rate (>5%)
- High latency (>5 seconds)
- MCP server unavailability
- Throttling events

## Troubleshooting

### Agent Not Responding

1. Check Lambda function logs:
```bash
aws logs tail /aws/lambda/knowledgebase-agent --follow
```

2. Verify IAM permissions:
```bash
aws lambda get-function --function-name knowledgebase-agent
```

3. Test MCP server connectivity:
```bash
aws agentcore invoke-tool \
  --gateway-id <gateway-id> \
  --tool-name search_content \
  --parameters '{"query":"test"}'
```

### Confluence API Errors

1. Verify credentials in AgentCore Identity:
```bash
aws agentcore get-token --vault-name confluence
```

2. Check Confluence MCP server logs

3. Verify API token permissions in Confluence

### High Latency

1. Check MCP server response time
2. Review relevance ranking algorithm performance
3. Consider increasing Lambda memory allocation
4. Check for rate limiting from Confluence API

### No Results Returned

1. Verify search query keywords
2. Check Confluence space permissions
3. Review relevance score threshold (default: 0.1)
4. Verify article content is indexed in Confluence

## Updating the Agent

To update the agent code:

```bash
# Make code changes in packages/agents/src/knowledgebase-agent/python

# Rebuild and redeploy
cd packages/infrastructure
npm run build
npm run cdk deploy ServiceDeskStack
```

The Lambda function will be updated with the new code automatically.

## Rollback

To rollback to a previous version:

```bash
# List previous stack versions
aws cloudformation list-stack-resources --stack-name ServiceDeskStack

# Rollback to previous version
aws cloudformation rollback-stack --stack-name ServiceDeskStack
```

## Cost Optimization

- Lambda invocations: ~$0.20 per 1M requests
- Lambda duration: ~$0.0000166667 per GB-second
- AgentCore Gateway: ~$0.001 per 1K tool invocations
- Confluence API: Check your Confluence plan limits

Estimated monthly cost for 1000 searches/day: ~$15-25

## Security

- Credentials stored in AgentCore Identity token vault
- Lambda function uses least-privilege IAM role
- All API calls encrypted with TLS 1.3
- CloudTrail audit logging enabled
- VPC deployment optional for enhanced security

## Support

For issues or questions:
1. Check CloudWatch Logs for error details
2. Review AgentCore Observability metrics
3. Consult the main README.md for architecture details
4. Contact AWS Support for AgentCore-specific issues
