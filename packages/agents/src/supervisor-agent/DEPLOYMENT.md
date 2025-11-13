# Supervisor Agent Deployment Guide

This guide covers the deployment of the Supervisor Agent to AWS AgentCore Runtime.

## Prerequisites

- AWS CLI configured with appropriate credentials
- AWS CDK CLI installed (`npm install -g aws-cdk`)
- Python 3.11+ installed
- Node.js 20+ installed
- Access to AWS account with permissions for:
  - Lambda
  - IAM
  - Amazon Bedrock
  - AgentCore services

## Project Structure

The Supervisor Agent consists of two parts:

1. **Python Agent Code**: Located in `packages/agents/src/supervisor-agent/python/`
2. **CDK Infrastructure**: Located in `packages/infrastructure/src/constructs/supervisor-agent.ts`

## Local Development Setup

### 1. Set up Python environment

```bash
cd packages/agents/src/supervisor-agent/python

# Create virtual environment
python3.11 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Install in development mode
pip install -e .
```

### 2. Run tests (optional)

```bash
# Install dev dependencies
pip install -e ".[dev]"

# Run tests
pytest

# Run with coverage
pytest --cov=supervisor_agent --cov-report=html
```

## Deployment

### Option 1: Deploy via CDK (Recommended)

The Supervisor Agent is automatically deployed as part of the Service Desk Stack.

```bash
# Navigate to infrastructure package
cd packages/infrastructure

# Install dependencies
npm install

# Build the project
npm run build

# Deploy the stack
cdk deploy ServiceDeskStack-dev

# Or for specific environment
cdk deploy ServiceDeskStack-prod
```

### Option 2: Deploy Python package only

If you need to update just the Python code without redeploying the entire stack:

```bash
cd packages/agents/src/supervisor-agent/python

# Build deployment package
make build

# The CDK will automatically bundle and deploy on next cdk deploy
```

## Configuration

### Environment Variables

The following environment variables are automatically configured by CDK:

- `AGENT_NAME`: Name of the agent (default: "supervisor-agent")
- `AGENT_VERSION`: Version of the agent (default: "1.0.0")
- `AGENTCORE_MEMORY_ENDPOINT`: AgentCore Memory service endpoint
- `AGENTCORE_GATEWAY_ENDPOINT`: AgentCore Gateway service endpoint
- `AGENTCORE_IDENTITY_ENDPOINT`: AgentCore Identity service endpoint
- `AGENTCORE_RUNTIME_ENDPOINT`: AgentCore Runtime service endpoint
- `AWS_REGION`: AWS region
- `WEBSOCKET_API_ENDPOINT`: WebSocket API endpoint
- `LOG_LEVEL`: Logging level (default: "INFO")
- `INTENT_ANALYSIS_MODEL`: Bedrock model ID
- `MAX_SUB_AGENT_RETRIES`: Maximum retries (default: 3)
- `SUB_AGENT_TIMEOUT_SECONDS`: Timeout in seconds (default: 30)

### Configuration Files

#### agent-config.json

Located at `config/agent-config.json`, this file contains the main agent configuration. Environment variables are substituted at runtime.

#### sub-agents.json

Located at `config/sub-agents.json`, this file defines the registry of available sub-agents.

To add a new sub-agent:

1. Add entry to `sub-agents.json`:
```json
{
  "name": "new-agent",
  "type": "specialized",
  "capabilities": ["action1", "action2"],
  "mcp_server": "new-mcp-server",
  "description": "Description of the agent",
  "enabled": true
}
```

2. Register the MCP server in AgentCore Gateway (via CDK)
3. Redeploy the stack

## Verification

### 1. Check Lambda Function

```bash
# Get function details
aws lambda get-function --function-name dev-supervisor-agent

# Check logs
aws logs tail /aws/lambda/dev-supervisor-agent --follow
```

### 2. Test Invocation

```bash
# Test with sample event
aws lambda invoke \
  --function-name dev-supervisor-agent \
  --payload file://test-event.json \
  response.json

# View response
cat response.json
```

Sample test event (`test-event.json`):
```json
{
  "type": "session_start",
  "session_id": "test-session-123",
  "client_phone": "+1234567890",
  "operator_id": "operator-456"
}
```

### 3. Check CloudWatch Metrics

Navigate to CloudWatch console and check:
- Lambda invocations
- Error rates
- Duration
- AgentCore metrics (via AgentCore Observability dashboard)

## Troubleshooting

### Common Issues

#### 1. Import Errors

**Problem**: `ModuleNotFoundError: No module named 'supervisor_agent'`

**Solution**: Ensure the Lambda bundling includes the package:
```bash
cd packages/infrastructure
npm run build
cdk deploy --force
```

#### 2. Permission Errors

**Problem**: `AccessDeniedException` when accessing AgentCore services

**Solution**: Check IAM role permissions in `supervisor-agent.ts`:
- Bedrock model access
- AgentCore Memory access
- AgentCore Gateway access
- AgentCore Identity access

#### 3. Timeout Errors

**Problem**: Lambda timeout during agent execution

**Solution**: Increase timeout in CDK construct:
```typescript
timeout: cdk.Duration.seconds(300), // Increase as needed
```

#### 4. Memory Errors

**Problem**: Lambda out of memory

**Solution**: Increase memory in CDK construct:
```typescript
memorySize: 2048, // Increase as needed
```

### Debug Mode

Enable debug logging:

```bash
# Update environment variable
aws lambda update-function-configuration \
  --function-name dev-supervisor-agent \
  --environment Variables={LOG_LEVEL=DEBUG,...}
```

## Monitoring

### CloudWatch Logs

View logs in CloudWatch:
```bash
aws logs tail /aws/lambda/dev-supervisor-agent --follow
```

### AgentCore Observability

Access the AgentCore dashboard:
1. Navigate to CloudWatch console
2. Select "Dashboards"
3. Open "AgentCore-dev" dashboard
4. View agent metrics, traces, and performance

### X-Ray Tracing

View traces in AWS X-Ray:
1. Navigate to X-Ray console
2. Select "Traces"
3. Filter by service name: "supervisor-agent"

## Rollback

If deployment fails or issues occur:

```bash
# Rollback to previous version
cdk deploy ServiceDeskStack-dev --rollback

# Or manually update Lambda code
aws lambda update-function-code \
  --function-name dev-supervisor-agent \
  --s3-bucket <previous-bucket> \
  --s3-key <previous-key>
```

## Cost Optimization

- Monitor token usage in CloudWatch metrics
- Adjust memory size based on actual usage
- Use reserved concurrency for predictable workloads
- Implement caching for frequent queries
- Optimize prompt length for intent analysis

## Security

- Credentials are managed via AgentCore Identity
- All data in transit is encrypted with TLS 1.3
- Lambda execution role follows least privilege principle
- AgentCore Memory data is encrypted at rest with KMS
- CloudTrail logs all API calls for audit

## Next Steps

After deploying the Supervisor Agent:

1. Deploy Service Desk Agent (Task 8)
2. Deploy Knowledgebase Agent (Task 9)
3. Configure MCP servers (HaloPSA, Confluence)
4. Test end-to-end call flow
5. Monitor performance and optimize

## Support

For issues or questions:
- Check CloudWatch logs for errors
- Review AgentCore Observability dashboard
- Consult AWS documentation for AgentCore services
- Review task implementation documentation in `.kiro/specs/`
