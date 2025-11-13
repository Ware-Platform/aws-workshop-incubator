import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import * as path from 'path';

export interface SupervisorAgentProps {
  /**
   * AgentCore Memory endpoint
   */
  memoryEndpoint: string;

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
   * WebSocket API endpoint for sending insights
   */
  websocketEndpoint?: string;

  /**
   * Intent analysis model ID
   */
  intentAnalysisModel?: string;

  /**
   * Log level
   */
  logLevel?: string;

  /**
   * Maximum sub-agent retries
   */
  maxSubAgentRetries?: number;

  /**
   * Sub-agent timeout in seconds
   */
  subAgentTimeoutSeconds?: number;
}

/**
 * Supervisor Agent construct for AgentCore Runtime deployment
 * 
 * This construct creates a Lambda function that hosts the Supervisor Agent
 * and configures it to work with AgentCore services.
 */
export class SupervisorAgent extends Construct {
  public readonly function: lambda.Function;
  public readonly role: iam.Role;

  constructor(scope: Construct, id: string, props: SupervisorAgentProps) {
    super(scope, id);

    // Create IAM role for the agent
    this.role = new iam.Role(this, 'AgentRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: 'Execution role for Supervisor Agent',
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
      ],
    });

    // Add permissions for AgentCore services
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:InvokeModel',
          'bedrock:InvokeModelWithResponseStream',
        ],
        resources: ['*'],
      })
    );

    // Add permissions for AgentCore Memory
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'agentcore:GetMemory',
          'agentcore:PutMemory',
          'agentcore:DeleteMemory',
          'agentcore:QueryMemory',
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

    // Add permissions for AgentCore Identity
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
      '../../../agents/src/supervisor-agent/python'
    );

    this.function = new lambda.Function(this, 'Function', {
      runtime: lambda.Runtime.PYTHON_3_11,
      handler: 'supervisor_agent.handler.lambda_handler',
      code: lambda.Code.fromAsset(agentPath, {
        bundling: {
          image: lambda.Runtime.PYTHON_3_11.bundlingImage,
          command: [
            'bash',
            '-c',
            [
              'pip install -r requirements.txt -t /asset-output',
              'cp -r src/supervisor_agent /asset-output/',
              'cp -r config /asset-output/',
            ].join(' && '),
          ],
        },
      }),
      role: this.role,
      timeout: cdk.Duration.seconds(300),
      memorySize: 1024,
      environment: {
        AGENT_NAME: 'supervisor-agent',
        AGENT_VERSION: '1.0.0',
        AGENTCORE_MEMORY_ENDPOINT: props.memoryEndpoint,
        AGENTCORE_GATEWAY_ENDPOINT: props.gatewayEndpoint,
        AGENTCORE_IDENTITY_ENDPOINT: props.identityEndpoint,
        AGENTCORE_RUNTIME_ENDPOINT: props.runtimeEndpoint,
        AWS_REGION: cdk.Stack.of(this).region,
        WEBSOCKET_API_ENDPOINT: props.websocketEndpoint || '',
        LOG_LEVEL: props.logLevel || 'INFO',
        INTENT_ANALYSIS_MODEL:
          props.intentAnalysisModel || 'anthropic.claude-3-sonnet-20240229-v1:0',
        MAX_SUB_AGENT_RETRIES: (props.maxSubAgentRetries || 3).toString(),
        SUB_AGENT_TIMEOUT_SECONDS: (props.subAgentTimeoutSeconds || 30).toString(),
      },
      logRetention: logs.RetentionDays.ONE_MONTH,
      description: 'Supervisor Agent for AgentCore Service Desk System',
    });

    // Add tags
    cdk.Tags.of(this.function).add('Agent', 'SupervisorAgent');
    cdk.Tags.of(this.function).add('Component', 'AgentCore');

    // Output the function ARN
    new cdk.CfnOutput(this, 'FunctionArn', {
      value: this.function.functionArn,
      description: 'Supervisor Agent Lambda Function ARN',
      exportName: 'SupervisorAgentFunctionArn',
    });
  }

  /**
   * Grant the agent permission to invoke another Lambda function
   */
  public grantInvoke(grantee: iam.IGrantable): iam.Grant {
    return this.function.grantInvoke(grantee);
  }

  /**
   * Grant the agent permission to publish to WebSocket API
   */
  public grantWebSocketPublish(apiId: string): void {
    this.role.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['execute-api:ManageConnections'],
        resources: [
          `arn:aws:execute-api:${cdk.Stack.of(this).region}:${
            cdk.Stack.of(this).account
          }:${apiId}/*`,
        ],
      })
    );
  }
}
