# Task 6: AgentCore Services Configuration - Implementation Guide

## Overview

This document describes the implementation of Amazon Bedrock AgentCore services for the service desk system. The implementation includes four core AgentCore components: Memory, Identity, Gateway, and Observability.

## Implemented Components

### 6.1 AgentCore Memory

**File**: `packages/infrastructure/src/constructs/agentcore-memory.ts`

**Purpose**: Provides persistent memory storage for agents to maintain conversation context across interactions.

**Key Features**:
- Short-term memory (1 day retention) for active call sessions
- Long-term memory (90 days retention) for client history and preferences
- KMS encryption for data at rest
- IAM roles for secure agent access
- CloudWatch logging for memory operations

**Configuration**:
```typescript
const memory = new AgentCoreMemory(this, 'AgentCoreMemory', {
  environment: 'dev',
  shortTermRetentionDays: 1,
  longTermRetentionDays: 90,
  enableEncryption: true,
});
```

**Outputs**:
- Memory Store ID
- Memory Access Role ARN
- Encryption Key ARN
- Log Group Name

### 6.2 AgentCore Identity

**File**: `packages/infrastructure/src/constructs/agentcore-identity.ts`

**Purpose**: Manages secure credentials for MCP server authentication using AWS Secrets Manager.

**Key Features**:
- Token vaults (Secrets Manager) for HaloPSA and Confluence credentials
- Secure credential storage with encryption
- IAM roles for agent access to credentials
- Support for multiple authentication types (OAuth2, API Key, Basic Auth)

**Configuration**:
```typescript
const identity = new AgentCoreIdentity(this, 'AgentCoreIdentity', {
  environment: 'dev',
  tokenVaults: [
    {
      name: 'halopsa',
      description: 'HaloPSA MCP Server credentials',
    },
    {
      name: 'confluence',
      description: 'Confluence MCP Server credentials',
    },
  ],
});
```

**Token Vault Setup**:
After deployment, credentials must be manually added to the Secrets Manager secrets:
1. Navigate to AWS Secrets Manager console
2. Find secrets: `dev/agentcore/identity/halopsa` and `dev/agentcore/identity/confluence`
3. Store credentials in JSON format:
   ```json
   {
     "token": "your-api-key-or-oauth-token"
   }
   ```

**Outputs**:
- Identity Store ID
- Identity Access Role ARN
- Token Vault ARNs for each MCP server

### 6.3 AgentCore Gateway

**File**: `packages/infrastructure/src/constructs/agentcore-gateway.ts`

**Purpose**: Manages integration with external MCP servers (HaloPSA and Confluence).

**Key Features**:
- MCP server registration and configuration
- Authentication integration with AgentCore Identity
- Request/response logging
- IAM permissions for agent invocations

**Configuration**:
```typescript
const gateway = new AgentCoreGateway(this, 'AgentCoreGateway', {
  environment: 'dev',
  mcpServers: [
    {
      name: 'halopsa',
      description: 'HaloPSA ticketing system MCP server',
      endpoint: 'https://halopsa-mcp.example.com',
      authenticationType: 'oauth2',
      tokenVaultSecret: identity.getTokenVault('halopsa'),
    },
    {
      name: 'confluence',
      description: 'Confluence knowledge base MCP server',
      endpoint: 'https://confluence-mcp.example.com',
      authenticationType: 'api_key',
      tokenVaultSecret: identity.getTokenVault('confluence'),
    },
  ],
  enableLogging: true,
});
```

**MCP Server Endpoints**:
- Set via environment variables: `HALOPSA_MCP_ENDPOINT` and `CONFLUENCE_MCP_ENDPOINT`
- Default placeholder endpoints are used if not specified

**Outputs**:
- Gateway ID
- Gateway Access Role ARN
- MCP Server Endpoints
- List of registered MCP servers

### 6.4 AgentCore Observability

**File**: `packages/infrastructure/src/constructs/agentcore-observability.ts`

**Purpose**: Provides monitoring, logging, and alerting for agent operations.

**Key Features**:
- CloudWatch Dashboard with agent metrics
- X-Ray tracing for agent invocations
- CloudWatch Alarms for errors and latency
- SNS notifications for alarm events
- Structured logging for all agent operations

**Configuration**:
```typescript
const observability = new AgentCoreObservability(this, 'AgentCoreObservability', {
  environment: 'dev',
  enableXRayTracing: true,
  enableAlarms: true,
  errorRateThreshold: 5,      // 5% error rate threshold
  latencyThreshold: 5000,     // 5 seconds latency threshold
});
```

**Dashboard Metrics**:
- Agent Invocations (count)
- Agent Errors (count)
- Agent Latency (milliseconds)
- Token Usage (count)

**Alarms**:
1. **High Error Rate**: Triggers when error rate exceeds 5%
2. **High Latency**: Triggers when latency exceeds 5 seconds
3. **Runtime Errors**: Triggers when AgentCore Runtime experiences errors

**Outputs**:
- Dashboard URL
- Agent Log Group Name
- Observability Role ARN
- Alarm Topic ARN

## Integration with Service Desk Stack

The AgentCore services are integrated into the main `ServiceDeskStack`:

```typescript
// Create AgentCore services
this.agentCoreMemory = new AgentCoreMemory(this, 'AgentCoreMemory', { ... });
this.agentCoreIdentity = new AgentCoreIdentity(this, 'AgentCoreIdentity', { ... });
this.agentCoreGateway = new AgentCoreGateway(this, 'AgentCoreGateway', { ... });
this.agentCoreObservability = new AgentCoreObservability(this, 'AgentCoreObservability', { ... });

// Grant Event Router access to AgentCore services
this.agentCoreMemory.grantMemoryAccess(this.eventRouterFunction);
this.agentCoreGateway.grantInvoke(this.eventRouterFunction);
this.agentCoreObservability.grantMetricsAccess(this.eventRouterFunction);

// Pass AgentCore identifiers to Lambda functions
this.eventRouterFunction.addEnvironment('AGENTCORE_MEMORY_ID', this.agentCoreMemory.memoryStoreId);
this.eventRouterFunction.addEnvironment('AGENTCORE_GATEWAY_ID', this.agentCoreGateway.gatewayId);
this.eventRouterFunction.addEnvironment('AGENTCORE_IDENTITY_ID', this.agentCoreIdentity.identityStoreId);
```

## Deployment

### Prerequisites

1. AWS CLI configured with appropriate credentials
2. AWS CDK CLI installed (`npm install -g aws-cdk`)
3. Node.js 20.x or later

### Deployment Steps

1. **Build the infrastructure package**:
   ```bash
   cd packages/infrastructure
   npm run build
   ```

2. **Synthesize CloudFormation template**:
   ```bash
   npm run synth
   ```

3. **Deploy the stack**:
   ```bash
   npm run deploy
   ```

4. **Configure MCP server credentials** (post-deployment):
   - Navigate to AWS Secrets Manager
   - Update secrets with actual credentials:
     - `dev/agentcore/identity/halopsa`
     - `dev/agentcore/identity/confluence`

5. **Set MCP server endpoints** (optional):
   ```bash
   export HALOPSA_MCP_ENDPOINT=https://your-halopsa-mcp-server.com
   export CONFLUENCE_MCP_ENDPOINT=https://your-confluence-mcp-server.com
   ```

### Verification

After deployment, verify the following:

1. **CloudFormation Stack**: Check that all resources are created successfully
2. **Secrets Manager**: Verify token vaults are created
3. **CloudWatch Dashboard**: Access the dashboard URL from stack outputs
4. **IAM Roles**: Verify roles have correct permissions
5. **CloudWatch Logs**: Check log groups are created

## Environment Configuration

The AgentCore services use environment-specific configuration from `packages/infrastructure/src/config/environment.ts`:

```typescript
agentCore: {
  memoryRetentionDays: 90,      // Long-term memory retention
  observabilityEnabled: true,    // Enable X-Ray tracing
}
```

## Security Considerations

1. **Encryption**: All data at rest is encrypted using AWS KMS
2. **IAM Roles**: Least privilege access for all components
3. **Secrets Management**: Credentials stored in AWS Secrets Manager
4. **Network Security**: All communications use TLS 1.3
5. **Audit Logging**: All operations logged to CloudWatch

## Cost Optimization

- Memory retention periods are configurable per environment
- CloudWatch log retention set to 1 month
- Secrets Manager secrets retained on stack deletion (RETAIN policy)
- Pay-per-use pricing for AgentCore services

## Troubleshooting

### Common Issues

1. **Missing Credentials**: Ensure token vaults are populated with valid credentials
2. **Permission Errors**: Verify IAM roles have correct policies attached
3. **MCP Server Connectivity**: Check MCP server endpoints are accessible
4. **High Costs**: Review memory retention periods and log retention settings

### Debugging

- Check CloudWatch Logs: `/aws/bedrock/agentcore/*`
- Review X-Ray traces for agent invocations
- Monitor CloudWatch Dashboard for metrics
- Check SNS alarm notifications

## Next Steps

After completing this task, proceed to:
- **Task 7**: Implement Supervisor Agent using Strands framework
- **Task 8**: Implement Service Desk Agent (Ticket Agent)
- **Task 9**: Implement Knowledgebase Agent

## References

- [AWS Bedrock AgentCore Documentation](https://docs.aws.amazon.com/bedrock/)
- [AWS CDK Documentation](https://docs.aws.amazon.com/cdk/)
- [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/)
- [CloudWatch Observability](https://docs.aws.amazon.com/cloudwatch/)
