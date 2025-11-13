# Service Desk Agent Deployment Guide

This guide covers deploying the Service Desk Agent to AWS AgentCore Runtime.

## Prerequisites

1. AWS Account with appropriate permissions
2. AWS CDK installed and configured
3. Python 3.11 or later
4. HaloPSA MCP Server deployed and registered in AgentCore Gateway
5. AgentCore services configured (Gateway, Identity, Runtime)

## Architecture

The Service Desk Agent is deployed as an AWS Lambda function that:
- Integrates with AgentCore Gateway to access HaloPSA MCP Server
- Uses AgentCore Identity for secure credential management
- Can be invoked by the Supervisor Agent or directly via API

## Deployment Steps

### 1. Configure HaloPSA Credentials in AgentCore Identity

Before deploying the agent, ensure HaloPSA credentials are stored in AgentCore Identity:

```bash
# Store HaloPSA API credentials
aws bedrock-agent create-agent-knowledge-base \
  --agent-id halopsa-mcp-server \
  --credentials '{
    "api_url": "https://your-halopsa-instance.com/api",
    "client_id": "your-client-id",
    "client_secret": "your-client-secret"
  }'
```

### 2. Register HaloPSA MCP Server in AgentCore Gateway

```bash
# Register the MCP server
aws bedrock-agent create-agent \
  --agent-name halopsa-mcp-server \
  --agent-resource-role-arn arn:aws:iam::ACCOUNT:role/HaloPSAMCPServerRole \
  --foundation-model anthropic.claude-3-sonnet-20240229-v1:0
```

### 3. Deploy via CDK

The Service Desk Agent is deployed as part of the main infrastructure stack:

```bash
cd packages/infrastructure

# Install dependencies
npm install

# Deploy the stack
npm run cdk deploy ServiceDeskStack

# Or deploy all stacks
npm run cdk deploy --all
```

### 4. Verify Deployment

After deployment, verify the agent is working:

```bash
# Get the Lambda function name
FUNCTION_NAME=$(aws cloudformation describe-stacks \
  --stack-name ServiceDeskStack \
  --query 'Stacks[0].Outputs[?OutputKey==`ServiceDeskAgentFunctionArn`].OutputValue' \
  --output text)

# Test the agent with a sample request
aws lambda invoke \
  --function-name $FUNCTION_NAME \
  --payload '{
    "action": "query_by_phone",
    "parameters": {
      "phone_number": "+1234567890"
    }
  }' \
  response.json

# Check the response
cat response.json
```

## Configuration

### Environment Variables

The agent uses the following environment variables (configured automatically by CDK):

| Variable | Description | Default |
|----------|-------------|---------|
| `AGENT_NAME` | Agent name | `service-desk-agent` |
| `AGENT_VERSION` | Agent version | `1.0.0` |
| `AGENTCORE_GATEWAY_ENDPOINT` | AgentCore Gateway endpoint | Required |
| `AGENTCORE_IDENTITY_ENDPOINT` | AgentCore Identity endpoint | Required |
| `AGENTCORE_RUNTIME_ENDPOINT` | AgentCore Runtime endpoint | Required |
| `AWS_REGION` | AWS region | Stack region |
| `HALOPSA_MCP_SERVER_NAME` | HaloPSA MCP server name | `halopsa-mcp-server` |
| `HALOPSA_TIMEOUT_SECONDS` | HaloPSA API timeout | `30` |
| `HALOPSA_MAX_RETRIES` | Max retry attempts | `3` |
| `HALOPSA_RATE_LIMIT` | Requests per second | `10` |
| `LOG_LEVEL` | Logging level | `INFO` |
| `RESPONSE_TIMEOUT_SECONDS` | Response timeout | `30` |

### IAM Permissions

The agent requires the following IAM permissions:

- `bedrock-agent-runtime:InvokeAgent` - To invoke HaloPSA MCP Server
- `bedrock-agent:GetAgent` - To get MCP server details
- `bedrock-agent:GetAgentKnowledgeBase` - To retrieve credentials
- `agentcore:InvokeAgent` - To invoke via AgentCore Gateway
- `agentcore:InvokeTool` - To invoke MCP tools
- `agentcore:GetCredentials` - To retrieve HaloPSA credentials
- `agentcore:GetToken` - To get authentication tokens

## Integration with Supervisor Agent

To integrate the Service Desk Agent with the Supervisor Agent:

### 1. Register in Supervisor Agent Configuration

Update the Supervisor Agent's sub-agent registry:

```json
{
  "sub_agents": {
    "service_desk": {
      "name": "service-desk-agent",
      "type": "specialized",
      "capabilities": [
        "query_by_phone",
        "query_by_name",
        "get_ticket_details",
        "search_tickets"
      ],
      "lambda_function_arn": "arn:aws:lambda:REGION:ACCOUNT:function:ServiceDeskAgent",
      "timeout_seconds": 30
    }
  }
}
```

### 2. Grant Invocation Permissions

The CDK stack automatically grants the Supervisor Agent permission to invoke the Service Desk Agent.

## Monitoring

### CloudWatch Logs

Agent logs are available in CloudWatch Logs:

```bash
# View recent logs
aws logs tail /aws/lambda/ServiceDeskAgent --follow
```

### CloudWatch Metrics

Key metrics to monitor:

- **Invocations**: Number of agent invocations
- **Duration**: Execution time
- **Errors**: Failed invocations
- **Throttles**: Rate-limited requests

### Custom Metrics

The agent emits custom metrics:

- `ServiceDeskAgent.TicketsFound`: Number of tickets returned
- `ServiceDeskAgent.MCPServerLatency`: HaloPSA API latency
- `ServiceDeskAgent.CacheHits`: Cache hit rate (if caching enabled)

## Troubleshooting

### Common Issues

#### 1. HaloPSA Authentication Failure

**Symptom**: Agent returns authentication errors

**Solution**:
```bash
# Verify credentials in AgentCore Identity
aws bedrock-agent get-agent-knowledge-base \
  --agent-id halopsa-mcp-server

# Update credentials if needed
aws bedrock-agent update-agent-knowledge-base \
  --agent-id halopsa-mcp-server \
  --credentials '{...}'
```

#### 2. MCP Server Not Found

**Symptom**: Agent cannot find HaloPSA MCP Server

**Solution**:
```bash
# Verify MCP server is registered
aws bedrock-agent get-agent \
  --agent-id halopsa-mcp-server

# Check environment variable
aws lambda get-function-configuration \
  --function-name ServiceDeskAgent \
  --query 'Environment.Variables.HALOPSA_MCP_SERVER_NAME'
```

#### 3. Timeout Errors

**Symptom**: Agent times out before completing requests

**Solution**:
- Increase `HALOPSA_TIMEOUT_SECONDS` environment variable
- Increase Lambda timeout in CDK construct
- Check HaloPSA API performance

#### 4. Rate Limiting

**Symptom**: Agent receives rate limit errors from HaloPSA

**Solution**:
- Adjust `HALOPSA_RATE_LIMIT` environment variable
- Implement request queuing
- Contact HaloPSA support to increase rate limits

## Updating the Agent

To update the agent code:

```bash
# Make code changes
cd packages/agents/src/service-desk-agent/python

# Test locally
make test

# Deploy via CDK
cd ../../../infrastructure
npm run cdk deploy ServiceDeskStack
```

## Rollback

To rollback to a previous version:

```bash
# List stack versions
aws cloudformation list-stack-resources \
  --stack-name ServiceDeskStack

# Rollback to previous version
aws cloudformation rollback-stack \
  --stack-name ServiceDeskStack
```

## Cost Optimization

### Lambda Optimization

- **Memory**: Start with 512MB, adjust based on actual usage
- **Timeout**: Set to minimum required (30-60 seconds)
- **Provisioned Concurrency**: Only if needed for consistent latency

### API Call Optimization

- Implement caching for frequently accessed tickets
- Batch requests when possible
- Use appropriate rate limiting

### Estimated Costs

For 1000 invocations/day with 30-second average duration:

- Lambda: ~$5/month
- CloudWatch Logs: ~$2/month
- AgentCore Gateway: ~$10/month
- **Total**: ~$17/month

## Security Best Practices

1. **Credentials**: Never hardcode credentials, always use AgentCore Identity
2. **IAM**: Follow principle of least privilege
3. **Encryption**: Enable encryption for logs and data at rest
4. **Network**: Deploy in VPC if accessing private HaloPSA instance
5. **Monitoring**: Enable CloudTrail for audit logging

## Support

For issues or questions:

1. Check CloudWatch Logs for error details
2. Review this deployment guide
3. Contact AWS Support for AgentCore issues
4. Contact HaloPSA support for API issues
