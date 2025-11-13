import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface McpServerConfig {
  /**
   * Name of the MCP server
   */
  name: string;

  /**
   * Description of the MCP server
   */
  description: string;

  /**
   * MCP server endpoint URL
   */
  endpoint: string;

  /**
   * Authentication type
   */
  authenticationType: 'oauth2' | 'api_key' | 'basic_auth';

  /**
   * Reference to the token vault (Secrets Manager secret) for authentication
   */
  tokenVaultSecret?: secretsmanager.ISecret;

  /**
   * Additional configuration for the MCP server
   */
  configuration?: Record<string, string>;
}

export interface AgentCoreGatewayProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * MCP server configurations
   */
  mcpServers: McpServerConfig[];

  /**
   * Enable request/response logging
   * Default: true
   */
  enableLogging?: boolean;
}

export class AgentCoreGateway extends Construct {
  public readonly gatewayId: string;
  public readonly mcpServers: Map<string, McpServerConfig>;
  public readonly gatewayAccessRole: iam.Role;

  constructor(scope: Construct, id: string, props: AgentCoreGatewayProps) {
    super(scope, id);

    const { environment, mcpServers } = props;
    const enableLogging = props.enableLogging !== false;
    this.mcpServers = new Map();

    // Create IAM role for agents to access AgentCore Gateway
    this.gatewayAccessRole = new iam.Role(this, 'GatewayAccessRole', {
      roleName: `${environment}-agentcore-gateway-access`,
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('bedrock.amazonaws.com'),
        new iam.ServicePrincipal('lambda.amazonaws.com')
      ),
      description: 'Role for agents to access AgentCore Gateway and MCP servers',
    });

    // Store MCP server configurations
    mcpServers.forEach((serverConfig) => {
      this.mcpServers.set(serverConfig.name, serverConfig);

      // Grant access to token vault if provided
      if (serverConfig.tokenVaultSecret) {
        serverConfig.tokenVaultSecret.grantRead(this.gatewayAccessRole);
      }

      // Output MCP server configuration
      new cdk.CfnOutput(this, `McpServer-${serverConfig.name}-Endpoint`, {
        value: serverConfig.endpoint,
        description: `MCP server endpoint for ${serverConfig.name}`,
        exportName: `${environment}-mcp-${serverConfig.name}-endpoint`,
      });
    });

    // Grant permissions to access AgentCore Gateway service
    this.gatewayAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:InvokeAgent',
          'bedrock:InvokeModel',
          'bedrock:GetAgentGateway',
          'bedrock:ListAgentGateways',
        ],
        resources: [
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent/*`,
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-gateway/*`,
        ],
      })
    );

    // Add CloudWatch Logs permissions
    this.gatewayAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'logs:CreateLogGroup',
          'logs:CreateLogStream',
          'logs:PutLogEvents',
        ],
        resources: [
          `arn:aws:logs:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:log-group:/aws/bedrock/agentcore/gateway/*`,
        ],
      })
    );

    // Create CloudWatch Log Group for gateway operations
    if (enableLogging) {
      const gatewayLogGroup = new logs.LogGroup(this, 'GatewayLogGroup', {
        logGroupName: `/aws/bedrock/agentcore/gateway/${environment}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      });

      new cdk.CfnOutput(this, 'GatewayLogGroupName', {
        value: gatewayLogGroup.logGroupName,
        description: 'CloudWatch Log Group for gateway operations',
      });
    }

    // Generate gateway identifier
    this.gatewayId = `${environment}-service-desk-gateway`;

    // Stack outputs
    new cdk.CfnOutput(this, 'GatewayId', {
      value: this.gatewayId,
      description: 'AgentCore Gateway Identifier',
      exportName: `${environment}-agentcore-gateway-id`,
    });

    new cdk.CfnOutput(this, 'GatewayAccessRoleArn', {
      value: this.gatewayAccessRole.roleArn,
      description: 'IAM Role ARN for AgentCore Gateway access',
      exportName: `${environment}-agentcore-gateway-role-arn`,
    });

    new cdk.CfnOutput(this, 'RegisteredMcpServers', {
      value: Array.from(this.mcpServers.keys()).join(', '),
      description: 'List of registered MCP servers',
    });

    // Add tags
    cdk.Tags.of(this).add('Component', 'AgentCoreGateway');
    cdk.Tags.of(this).add('Environment', environment);
    cdk.Tags.of(this).add('ManagedBy', 'CDK');
  }

  /**
   * Get MCP server configuration by name
   */
  public getMcpServer(name: string): McpServerConfig | undefined {
    return this.mcpServers.get(name);
  }

  /**
   * Grant a principal access to invoke MCP servers via the gateway
   */
  public grantInvoke(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: [
        'bedrock:InvokeAgent',
        'bedrock:GetAgentGateway',
      ],
      resourceArns: [
        `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-gateway/*`,
      ],
    });
  }

  /**
   * Grant a principal access to a specific MCP server's token vault
   */
  public grantMcpServerAccess(grantee: iam.IGrantable, serverName: string): void {
    const server = this.mcpServers.get(serverName);
    if (!server) {
      throw new Error(`MCP server '${serverName}' not found`);
    }
    if (server.tokenVaultSecret) {
      server.tokenVaultSecret.grantRead(grantee);
    }
  }
}
