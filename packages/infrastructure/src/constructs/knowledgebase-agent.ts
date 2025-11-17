import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import * as path from 'path';

export interface KnowledgebaseAgentProps {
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
   * Confluence MCP server name
   */
  confluenceMcpServerName?: string;

  /**
   * Confluence timeout in seconds
   */
  confluenceTimeoutSeconds?: number;

  /**
   * Confluence max retries
   */
  confluenceMaxRetries?: number;

  /**
   * Confluence rate limit per second
   */
  confluenceRateLimit?: number;

  /**
   * Maximum number of results to return
   */
  maxResults?: number;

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
 * Knowledgebase Agent construct for AgentCore Runtime deployment
 * 
 * This construct creates a Lambda function that hosts the Knowledgebase Agent
 * and configures it to work with AgentCore Gateway and Confluence MCP Server.
 */
export class KnowledgebaseAgent extends Construct {
  public readonly function: lambda.Function;
  public readonly role: iam.Role;

  constructor(scope: Construct, id: string, props: KnowledgebaseAgentProps) {
    super(scope, id);

    // Create IAM role for the agent
    this.role = new iam.Role(this, 'AgentRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: 'Execution role for Knowledgebase Agent',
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

    // Add permissions for AgentCore Identity (to retrieve Confluence credentials)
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
      '../../../agents/src/knowledgebase-agent/python'
    );

    this.function = new lambda.Function(this, 'Function', {
      runtime: lambda.Runtime.PYTHON_3_11,
      handler: 'knowledgebase_agent.handler.lambda_handler',
      code: lambda.Code.fromAsset(agentPath, {
        bundling: {
          image: lambda.Runtime.PYTHON_3_11.bundlingImage,
          command: [
            'bash',
            '-c',
            [
              'pip install -r requirements.txt -t /asset-output',
              'cp -r src/knowledgebase_agent /asset-output/',
              'cp -r config /asset-output/',
            ].join(' && '),
          ],
        },
      }),
      role: this.role,
      timeout: cdk.Duration.seconds(props.responseTimeoutSeconds || 60),
      memorySize: 512,
      environment: {
        AGENT_NAME: 'knowledgebase-agent',
        AGENT_VERSION: '1.0.0',
        AGENTCORE_GATEWAY_ENDPOINT: props.gatewayEndpoint,
        AGENTCORE_IDENTITY_ENDPOINT: props.identityEndpoint,
        AGENTCORE_RUNTIME_ENDPOINT: props.runtimeEndpoint,
        AWS_REGION: cdk.Stack.of(this).region,
        CONFLUENCE_MCP_SERVER_NAME: props.confluenceMcpServerName || 'confluence-mcp-server',
        CONFLUENCE_TIMEOUT_SECONDS: (props.confluenceTimeoutSeconds || 30).toString(),
        CONFLUENCE_MAX_RETRIES: (props.confluenceMaxRetries || 3).toString(),
        CONFLUENCE_RATE_LIMIT: (props.confluenceRateLimit || 10).toString(),
        CONFLUENCE_MAX_RESULTS: (props.maxResults || 5).toString(),
        LOG_LEVEL: props.logLevel || 'INFO',
        RESPONSE_TIMEOUT_SECONDS: (props.responseTimeoutSeconds || 30).toString(),
      },
      logRetention: logs.RetentionDays.ONE_MONTH,
      description: 'Knowledgebase Agent for Confluence knowledge base search',
    });

    // Add tags
    cdk.Tags.of(this.function).add('Agent', 'KnowledgebaseAgent');
    cdk.Tags.of(this.function).add('Component', 'AgentCore');
    cdk.Tags.of(this.function).add('SubAgent', 'true');

    // Output the function ARN
    new cdk.CfnOutput(this, 'FunctionArn', {
      value: this.function.functionArn,
      description: 'Knowledgebase Agent Lambda Function ARN',
      exportName: 'KnowledgebaseAgentFunctionArn',
    });
  }

  /**
   * Grant the agent permission to be invoked by another Lambda function
   */
  public grantInvoke(grantee: iam.IGrantable): iam.Grant {
    return this.function.grantInvoke(grantee);
  }

  /**
   * Grant the agent permission to access Confluence MCP server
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
