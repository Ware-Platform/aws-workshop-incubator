import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import * as path from 'path';

export interface ServiceDeskAgentProps {
  /**
   * AgentCore Gateway endpoint
   */
  gatewayEndpoint: string;

  /**
   * AgentCore Identity endpoint
   */
  identityEndpoint: string;

  /**
   * AgentCore Runtime endpoint
   */
  runtimeEndpoint: string;

  /**
   * HaloPSA MCP server name
   */
  haloPsaMcpServerName?: string;

  /**
   * HaloPSA timeout in seconds
   */
  haloPsaTimeoutSeconds?: number;

  /**
   * HaloPSA max retries
   */
  haloPsaMaxRetries?: number;

  /**
   * HaloPSA rate limit per second
   */
  haloPsaRateLimit?: number;

  /**
   * Log level
   */
  logLevel?: string;

  /**
   * Response timeout in seconds
   */
  responseTimeoutSeconds?: number;
}

/**
 * Service Desk Agent construct for AgentCore Runtime deployment
 * 
 * This construct creates a Lambda function that hosts the Service Desk Agent
 * and configures it to work with AgentCore Gateway and HaloPSA MCP Server.
 */
export class ServiceDeskAgent extends Construct {
  public readonly function: lambda.Function;
  public readonly role: iam.Role;

  constructor(scope: Construct, id: string, props: ServiceDeskAgentProps) {
    super(scope, id);

    // Create IAM role for the agent
    this.role = new iam.Role(this, 'AgentRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: 'Execution role for Service Desk Agent',
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
      ],
    });

    // Add permissions for Bedrock Agent Runtime (for MCP server invocation)
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock-agent-runtime:InvokeAgent',
          'bedrock-agent:GetAgent',
          'bedrock-agent:GetAgentKnowledgeBase',
        ],
        resources: ['*'],
      })
    );

    // Add permissions for AgentCore Gateway
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'agentcore:InvokeAgent',
          'agentcore:InvokeTool',
        ],
        resources: ['*'],
      })
    );

    // Add permissions for AgentCore Identity (to retrieve HaloPSA credentials)
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'agentcore:GetCredentials',
          'agentcore:GetToken',
        ],
        resources: ['*'],
      })
    );

    // Create Lambda function
    const agentPath = path.join(
      __dirname,
      '../../../agents/src/service-desk-agent/python'
    );

    this.function = new lambda.Function(this, 'Function', {
      runtime: lambda.Runtime.PYTHON_3_11,
      handler: 'service_desk_agent.handler.lambda_handler',
      code: lambda.Code.fromAsset(agentPath, {
        bundling: {
          image: lambda.Runtime.PYTHON_3_11.bundlingImage,
          command: [
            'bash',
            '-c',
            [
              'pip install -r requirements.txt -t /asset-output',
              'cp -r src/service_desk_agent /asset-output/',
              'cp -r config /asset-output/',
            ].join(' && '),
          ],
        },
      }),
      role: this.role,
      timeout: cdk.Duration.seconds(props.responseTimeoutSeconds || 60),
      memorySize: 512,
      environment: {
        AGENT_NAME: 'service-desk-agent',
        AGENT_VERSION: '1.0.0',
        AGENTCORE_GATEWAY_ENDPOINT: props.gatewayEndpoint,
        AGENTCORE_IDENTITY_ENDPOINT: props.identityEndpoint,
        AGENTCORE_RUNTIME_ENDPOINT: props.runtimeEndpoint,
        AWS_REGION: cdk.Stack.of(this).region,
        HALOPSA_MCP_SERVER_NAME: props.haloPsaMcpServerName || 'halopsa-mcp-server',
        HALOPSA_TIMEOUT_SECONDS: (props.haloPsaTimeoutSeconds || 30).toString(),
        HALOPSA_MAX_RETRIES: (props.haloPsaMaxRetries || 3).toString(),
        HALOPSA_RATE_LIMIT: (props.haloPsaRateLimit || 10).toString(),
        LOG_LEVEL: props.logLevel || 'INFO',
        RESPONSE_TIMEOUT_SECONDS: (props.responseTimeoutSeconds || 30).toString(),
      },
      logRetention: logs.RetentionDays.ONE_MONTH,
      description: 'Service Desk Agent for HaloPSA ticket management',
    });

    // Add tags
    cdk.Tags.of(this.function).add('Agent', 'ServiceDeskAgent');
    cdk.Tags.of(this.function).add('Component', 'AgentCore');
    cdk.Tags.of(this.function).add('SubAgent', 'true');

    // Output the function ARN
    new cdk.CfnOutput(this, 'FunctionArn', {
      value: this.function.functionArn,
      description: 'Service Desk Agent Lambda Function ARN',
      exportName: 'ServiceDeskAgentFunctionArn',
    });
  }

  /**
   * Grant the agent permission to be invoked by another Lambda function
   */
  public grantInvoke(grantee: iam.IGrantable): iam.Grant {
    return this.function.grantInvoke(grantee);
  }

  /**
   * Grant the agent permission to access HaloPSA MCP server
   */
  public grantMcpServerAccess(mcpServerArn: string): void {
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock-agent-runtime:InvokeAgent',
          'bedrock-agent:GetAgent',
        ],
        resources: [mcpServerArn],
      })
    );
  }
}
