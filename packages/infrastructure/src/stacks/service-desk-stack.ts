import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as path from 'path';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environment';
import { ConnectInstance } from '../constructs/connect-instance';
import { TranscribeAnalytics } from '../constructs/transcribe-analytics';
import { WebSocketApi } from '../constructs/websocket-api';
import { AgentCoreMemory } from '../constructs/agentcore-memory';
import { AgentCoreIdentity } from '../constructs/agentcore-identity';
import { AgentCoreGateway } from '../constructs/agentcore-gateway';
import { AgentCoreObservability } from '../constructs/agentcore-observability';
import { SupervisorAgent } from '../constructs/supervisor-agent';
import { ServiceDeskAgent } from '../constructs/service-desk-agent';
import { KnowledgebaseAgent } from '../constructs/knowledgebase-agent';
import { AuditTrail } from '../constructs/audit-trail';
import { OperatorAuth } from '../constructs/operator-auth';
import { DataEncryption } from '../constructs/data-encryption';
import { DataRetention } from '../constructs/data-retention';
import { MonitoringDashboards } from '../constructs/monitoring-dashboards';
import { MonitoringAlarms } from '../constructs/monitoring-alarms';

export interface ServiceDeskStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
}

export class ServiceDeskStack extends cdk.Stack {
  public readonly connectInstance: ConnectInstance;
  public readonly callHandlerFunction: lambda.IFunction;
  public readonly transcriptionHandlerFunction: lambda.IFunction;
  public readonly transcribeAnalytics: TranscribeAnalytics;
  public readonly webSocketApi: WebSocketApi;
  public readonly sessionManagerFunction: lambda.IFunction;
  public readonly eventRouterFunction: lambda.IFunction;
  public readonly insightsPublisherFunction: lambda.IFunction;
  public readonly agentCoreMemory: AgentCoreMemory;
  public readonly agentCoreIdentity: AgentCoreIdentity;
  public readonly agentCoreGateway: AgentCoreGateway;
  public readonly agentCoreObservability: AgentCoreObservability;
  public readonly supervisorAgent: SupervisorAgent;
  public readonly serviceDeskAgent: ServiceDeskAgent;
  public readonly knowledgebaseAgent: KnowledgebaseAgent;
  public readonly auditTrail: AuditTrail;
  public readonly operatorAuth: OperatorAuth;
  public readonly authorizerFunction: lambda.IFunction;
  public readonly dataEncryption: DataEncryption;
  public readonly dataRetention: DataRetention;
  public readonly monitoringDashboards: MonitoringDashboards;
  public readonly monitoringAlarms: MonitoringAlarms;

  constructor(scope: Construct, id: string, props: ServiceDeskStackProps) {
    super(scope, id, props);

    const { config } = props;

    // Create data encryption infrastructure
    this.dataEncryption = new DataEncryption(this, 'DataEncryption', {
      environment: config.environment,
      enableKeyRotation: true,
      keyDeletionWindowDays: 30,
    });

    // Create Lambda function for call handling
    this.callHandlerFunction = new nodejs.NodejsFunction(this, 'CallHandlerFunction', {
      functionName: `${config.environment}-call-handler`,
      entry: path.join(__dirname, '../../../lambdas/src/call-handler/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: config.lambda.memorySize,
      timeout: cdk.Duration.seconds(config.lambda.timeout),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Handles Amazon Connect call events and initializes sessions',
    });

    // Create Lambda function for transcription handling
    this.transcriptionHandlerFunction = new nodejs.NodejsFunction(
      this,
      'TranscriptionHandlerFunction',
      {
        functionName: `${config.environment}-transcription-handler`,
        entry: path.join(__dirname, '../../../lambdas/src/transcription-handler/index.ts'),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_20_X,
        memorySize: 512,
        timeout: cdk.Duration.seconds(60),
        environment: {
          ENVIRONMENT: config.environment,
          LOG_LEVEL: 'INFO',
        },
        logRetention: logs.RetentionDays.THREE_MONTHS,
        description: 'Processes real-time transcription events from Amazon Transcribe',
        bundling: {
          externalModules: ['@agentcore-service-desk/shared-types'],
          nodeModules: ['@agentcore-service-desk/shared-types'],
        },
      }
    );

    // Create Transcribe Analytics configuration
    this.transcribeAnalytics = new TranscribeAnalytics(this, 'TranscribeAnalytics', {
      transcriptionHandlerFunction: this.transcriptionHandlerFunction,
      vocabularyName: `${config.environment}-service-desk-vocabulary`,
      enableSpeakerDiarization: true,
      enableSentimentAnalysis: true,
      languageCode: 'en-US',
    });

    // Create Amazon Connect instance with contact flow
    this.connectInstance = new ConnectInstance(this, 'ConnectInstance', {
      instanceAlias: config.connect.instanceAlias,
      callHandlerFunction: this.callHandlerFunction,
      inboundCallsEnabled: true,
      outboundCallsEnabled: false,
      contactFlowLogsEnabled: true,
    });

    // Create IAM role for Connect to use Transcribe
    const connectTranscribeRole = new iam.Role(this, 'ConnectTranscribeRole', {
      assumedBy: new iam.ServicePrincipal('connect.amazonaws.com'),
      description: 'Role for Connect to use Transcribe services',
    });

    // Grant Connect permissions to use Transcribe
    this.transcribeAnalytics.grantTranscribePermissions(connectTranscribeRole);

    // Create Cognito authentication for operators
    this.operatorAuth = new OperatorAuth(this, 'OperatorAuth', {
      environment: config.environment,
      enableMfa: true,
      sessionDurationMinutes: 480, // 8 hours
    });

    // Create Lambda authorizer for WebSocket API
    this.authorizerFunction = new nodejs.NodejsFunction(this, 'WebSocketAuthorizerFunction', {
      functionName: `${config.environment}-websocket-authorizer`,
      entry: path.join(__dirname, '../../../lambdas/src/websocket-authorizer/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
        USER_POOL_ID: this.operatorAuth.userPool.userPoolId,
        CLIENT_ID: this.operatorAuth.userPoolClient.userPoolClientId,
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Authorizes WebSocket connections using Cognito JWT tokens',
      bundling: {
        externalModules: [],
        nodeModules: ['aws-jwt-verify'],
      },
    });

    // Grant authorizer permission to validate tokens
    this.operatorAuth.grantTokenValidation(this.authorizerFunction);

    // Create Lambda function for WebSocket $connect handler
    const connectHandlerFunction = new nodejs.NodejsFunction(this, 'ConnectHandlerFunction', {
      functionName: `${config.environment}-websocket-connect`,
      entry: path.join(__dirname, '../../../lambdas/src/session-manager/index.ts'),
      handler: 'connectHandler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Handles WebSocket connection events',
    });

    // Create Lambda function for WebSocket $disconnect handler
    const disconnectHandlerFunction = new nodejs.NodejsFunction(this, 'DisconnectHandlerFunction', {
      functionName: `${config.environment}-websocket-disconnect`,
      entry: path.join(__dirname, '../../../lambdas/src/session-manager/index.ts'),
      handler: 'disconnectHandler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Handles WebSocket disconnection events',
    });

    // Create Lambda function for WebSocket $default handler
    const defaultHandlerFunction = new nodejs.NodejsFunction(this, 'DefaultHandlerFunction', {
      functionName: `${config.environment}-websocket-default`,
      entry: path.join(__dirname, '../../../lambdas/src/session-manager/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Handles WebSocket default route messages',
    });

    // Create WebSocket API with Lambda integrations and authorizer
    this.webSocketApi = new WebSocketApi(this, 'WebSocketApi', {
      connectHandler: connectHandlerFunction,
      disconnectHandler: disconnectHandlerFunction,
      defaultHandler: defaultHandlerFunction,
      authorizerHandler: this.authorizerFunction,
      stageName: config.environment,
      enableLogging: true,
    });

    // Update Lambda functions with DynamoDB table name
    connectHandlerFunction.addEnvironment('CONNECTIONS_TABLE_NAME', this.webSocketApi.connectionsTable.tableName);
    disconnectHandlerFunction.addEnvironment('CONNECTIONS_TABLE_NAME', this.webSocketApi.connectionsTable.tableName);
    defaultHandlerFunction.addEnvironment('CONNECTIONS_TABLE_NAME', this.webSocketApi.connectionsTable.tableName);

    // Create Session Manager Lambda function (for session lifecycle events)
    this.sessionManagerFunction = new nodejs.NodejsFunction(this, 'SessionManagerFunction', {
      functionName: `${config.environment}-session-manager`,
      entry: path.join(__dirname, '../../../lambdas/src/session-manager/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: cdk.Duration.seconds(60),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
        CONNECTIONS_TABLE_NAME: this.webSocketApi.connectionsTable.tableName,
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Manages call session lifecycle and state',
    });

    // Grant Session Manager access to DynamoDB
    this.webSocketApi.connectionsTable.grantReadWriteData(this.sessionManagerFunction);

    // Create Event Router Lambda function
    this.eventRouterFunction = new nodejs.NodejsFunction(this, 'EventRouterFunction', {
      functionName: `${config.environment}-event-router`,
      entry: path.join(__dirname, '../../../lambdas/src/event-router/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: cdk.Duration.seconds(60),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
        AGENTCORE_RUNTIME_ENDPOINT: '', // To be configured when AgentCore is set up
        SUPERVISOR_AGENT_ID: '', // To be configured when Supervisor Agent is deployed
        BATCH_SIZE: '5',
        MAX_RETRIES: '3',
        RETRY_DELAY_MS: '1000',
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Routes transcription events to Supervisor Agent',
    });

    // Create Insights Publisher Lambda function
    this.insightsPublisherFunction = new nodejs.NodejsFunction(this, 'InsightsPublisherFunction', {
      functionName: `${config.environment}-insights-publisher`,
      entry: path.join(__dirname, '../../../lambdas/src/insights-publisher/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: cdk.Duration.seconds(60),
      environment: {
        ENVIRONMENT: config.environment,
        LOG_LEVEL: 'INFO',
        CONNECTIONS_TABLE_NAME: this.webSocketApi.connectionsTable.tableName,
        WEBSOCKET_API_ENDPOINT: this.webSocketApi.apiUrl.replace('wss://', 'https://'),
      },
      logRetention: logs.RetentionDays.THREE_MONTHS,
      description: 'Publishes agent insights to WebSocket connections',
    });

    // Grant Insights Publisher access to DynamoDB and WebSocket API
    this.webSocketApi.connectionsTable.grantReadWriteData(this.insightsPublisherFunction);
    this.webSocketApi.grantPostToConnection(this.insightsPublisherFunction);

    // Create AgentCore Memory configuration with encryption
    this.agentCoreMemory = new AgentCoreMemory(this, 'AgentCoreMemory', {
      environment: config.environment,
      shortTermRetentionDays: 1,
      longTermRetentionDays: config.agentCore.memoryRetentionDays,
      enableEncryption: true,
      encryptionKey: this.dataEncryption.masterKey,
    });

    // Create AgentCore Identity with token vaults for MCP servers
    this.agentCoreIdentity = new AgentCoreIdentity(this, 'AgentCoreIdentity', {
      environment: config.environment,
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

    // Create AgentCore Gateway with MCP server registrations
    this.agentCoreGateway = new AgentCoreGateway(this, 'AgentCoreGateway', {
      environment: config.environment,
      mcpServers: [
        {
          name: 'halopsa',
          description: 'HaloPSA ticketing system MCP server',
          endpoint: process.env.HALOPSA_MCP_ENDPOINT || 'https://halopsa-mcp.example.com',
          authenticationType: 'oauth2',
          tokenVaultSecret: this.agentCoreIdentity.getTokenVault('halopsa'),
        },
        {
          name: 'confluence',
          description: 'Confluence knowledge base MCP server',
          endpoint: process.env.CONFLUENCE_MCP_ENDPOINT || 'https://confluence-mcp.example.com',
          authenticationType: 'api_key',
          tokenVaultSecret: this.agentCoreIdentity.getTokenVault('confluence'),
        },
      ],
      enableLogging: true,
    });

    // Create AgentCore Observability
    this.agentCoreObservability = new AgentCoreObservability(this, 'AgentCoreObservability', {
      environment: config.environment,
      enableXRayTracing: config.agentCore.observabilityEnabled,
      enableAlarms: true,
      errorRateThreshold: 5,
      latencyThreshold: 5000,
    });

    // Create Supervisor Agent
    this.supervisorAgent = new SupervisorAgent(this, 'SupervisorAgent', {
      memoryEndpoint: `https://memory.agentcore.${this.region}.amazonaws.com`,
      gatewayEndpoint: `https://gateway.agentcore.${this.region}.amazonaws.com`,
      identityEndpoint: `https://identity.agentcore.${this.region}.amazonaws.com`,
      runtimeEndpoint: `https://runtime.agentcore.${this.region}.amazonaws.com`,
      websocketEndpoint: this.webSocketApi.apiUrl,
      intentAnalysisModel: 'anthropic.claude-3-sonnet-20240229-v1:0',
      logLevel: 'INFO',
      maxSubAgentRetries: 3,
      subAgentTimeoutSeconds: 30,
    });

    // Grant Supervisor Agent access to AgentCore services
    this.agentCoreMemory.grantMemoryAccess(this.supervisorAgent.function);
    this.agentCoreGateway.grantInvoke(this.supervisorAgent.function);
    this.agentCoreObservability.grantMetricsAccess(this.supervisorAgent.function);

    // Grant Supervisor Agent permission to publish to WebSocket API
    this.supervisorAgent.grantWebSocketPublish(this.webSocketApi.api.apiId);

    // Grant Event Router access to AgentCore services
    this.agentCoreMemory.grantMemoryAccess(this.eventRouterFunction);
    this.agentCoreGateway.grantInvoke(this.eventRouterFunction);
    this.agentCoreObservability.grantMetricsAccess(this.eventRouterFunction);

    // Update Event Router environment variables with AgentCore endpoints and Supervisor Agent
    if (this.eventRouterFunction instanceof nodejs.NodejsFunction) {
      this.eventRouterFunction.addEnvironment('AGENTCORE_MEMORY_ID', this.agentCoreMemory.memoryStoreId);
      this.eventRouterFunction.addEnvironment('AGENTCORE_GATEWAY_ID', this.agentCoreGateway.gatewayId);
      this.eventRouterFunction.addEnvironment('AGENTCORE_IDENTITY_ID', this.agentCoreIdentity.identityStoreId);
      this.eventRouterFunction.addEnvironment('SUPERVISOR_AGENT_FUNCTION_ARN', this.supervisorAgent.function.functionArn);
    }

    // Grant Event Router permission to invoke Supervisor Agent
    this.supervisorAgent.function.grantInvoke(this.eventRouterFunction);

    // Create Service Desk Agent (sub-agent for HaloPSA ticket management)
    this.serviceDeskAgent = new ServiceDeskAgent(this, 'ServiceDeskAgent', {
      gatewayEndpoint: `https://gateway.agentcore.${this.region}.amazonaws.com`,
      identityEndpoint: `https://identity.agentcore.${this.region}.amazonaws.com`,
      runtimeEndpoint: `https://runtime.agentcore.${this.region}.amazonaws.com`,
      haloPsaMcpServerName: 'halopsa-mcp-server',
      haloPsaTimeoutSeconds: 30,
      haloPsaMaxRetries: 3,
      haloPsaRateLimit: 10,
      logLevel: 'INFO',
      responseTimeoutSeconds: 60,
    });

    // Grant Service Desk Agent access to AgentCore services
    this.agentCoreGateway.grantInvoke(this.serviceDeskAgent.function);
    this.agentCoreObservability.grantMetricsAccess(this.serviceDeskAgent.function);

    // Grant Supervisor Agent permission to invoke Service Desk Agent
    this.serviceDeskAgent.grantInvoke(this.supervisorAgent.function);

    // Create Knowledgebase Agent (sub-agent for Confluence knowledge base search)
    this.knowledgebaseAgent = new KnowledgebaseAgent(this, 'KnowledgebaseAgent', {
      gatewayEndpoint: `https://gateway.agentcore.${this.region}.amazonaws.com`,
      identityEndpoint: `https://identity.agentcore.${this.region}.amazonaws.com`,
      runtimeEndpoint: `https://runtime.agentcore.${this.region}.amazonaws.com`,
      confluenceMcpServerName: 'confluence-mcp-server',
      confluenceTimeoutSeconds: 30,
      confluenceMaxRetries: 3,
      confluenceRateLimit: 10,
      maxResults: 5,
      logLevel: 'INFO',
      responseTimeoutSeconds: 60,
    });

    // Grant Knowledgebase Agent access to AgentCore services
    this.agentCoreGateway.grantInvoke(this.knowledgebaseAgent.function);
    this.agentCoreObservability.grantMetricsAccess(this.knowledgebaseAgent.function);

    // Grant Supervisor Agent permission to invoke Knowledgebase Agent
    this.knowledgebaseAgent.grantInvoke(this.supervisorAgent.function);

    // Create data retention and cleanup policies
    this.dataRetention = new DataRetention(this, 'DataRetention', {
      environment: config.environment,
      connectionsTable: this.webSocketApi.connectionsTable,
      agentCoreMemoryId: this.agentCoreMemory.memoryStoreId,
      callRecordingsBucket: this.dataEncryption.callRecordingsBucket,
      retentionDays: config.agentCore.memoryRetentionDays,
      cleanupSchedule: 'cron(0 2 * * ? *)', // Daily at 2 AM UTC
    });

    // Create CloudTrail audit logging
    this.auditTrail = new AuditTrail(this, 'AuditTrail', {
      environment: config.environment,
      s3RetentionDays: 90,
      cloudWatchRetentionDays: logs.RetentionDays.THREE_MONTHS,
      enableDataEvents: true,
      enableInsights: true,
    });

    // Add specific Lambda function event selectors for detailed audit logging
    this.auditTrail.addLambdaEventSelector([
      this.callHandlerFunction.functionArn,
      this.transcriptionHandlerFunction.functionArn,
      this.sessionManagerFunction.functionArn,
      this.eventRouterFunction.functionArn,
      this.insightsPublisherFunction.functionArn,
      this.supervisorAgent.function.functionArn,
      this.serviceDeskAgent.function.functionArn,
      this.knowledgebaseAgent.function.functionArn,
    ]);

    // Create comprehensive monitoring dashboards
    this.monitoringDashboards = new MonitoringDashboards(this, 'MonitoringDashboards', {
      environment: config.environment,
      lambdaFunctions: {
        callHandler: this.callHandlerFunction,
        transcriptionHandler: this.transcriptionHandlerFunction,
        sessionManager: this.sessionManagerFunction,
        eventRouter: this.eventRouterFunction,
        insightsPublisher: this.insightsPublisherFunction,
        supervisorAgent: this.supervisorAgent.function,
        serviceDeskAgent: this.serviceDeskAgent.function,
        knowledgebaseAgent: this.knowledgebaseAgent.function,
        dataCleanup: this.dataRetention.cleanupFunction,
      },
      dynamoTables: {
        connections: this.webSocketApi.connectionsTable,
      },
      agentCoreMemoryId: this.agentCoreMemory.memoryStoreId,
      agentCoreGatewayId: this.agentCoreGateway.gatewayId,
    });

    // Create monitoring alarms
    this.monitoringAlarms = new MonitoringAlarms(this, 'MonitoringAlarms', {
      environment: config.environment,
      alarmTopic: this.agentCoreObservability.alarmTopic,
      alarmEmails: config.monitoring?.alarmEmails,
      lambdaFunctions: {
        callHandler: this.callHandlerFunction,
        transcriptionHandler: this.transcriptionHandlerFunction,
        sessionManager: this.sessionManagerFunction,
        eventRouter: this.eventRouterFunction,
        insightsPublisher: this.insightsPublisherFunction,
        supervisorAgent: this.supervisorAgent.function,
        serviceDeskAgent: this.serviceDeskAgent.function,
        knowledgebaseAgent: this.knowledgebaseAgent.function,
      },
      transcribeErrorThreshold: 5,
      agentCoreErrorThreshold: 5,
      mcpServerErrorThreshold: 3,
      latencyThreshold: 5000,
      lambdaErrorRateThreshold: 5,
    });

    // Stack outputs for reference
    new cdk.CfnOutput(this, 'Environment', {
      value: config.environment,
      description: 'Deployment environment',
    });

    new cdk.CfnOutput(this, 'StackName', {
      value: this.stackName,
      description: 'CloudFormation stack name',
    });

    new cdk.CfnOutput(this, 'CallHandlerFunctionArn', {
      value: this.callHandlerFunction.functionArn,
      description: 'Call Handler Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'TranscriptionHandlerFunctionArn', {
      value: this.transcriptionHandlerFunction.functionArn,
      description: 'Transcription Handler Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'WebSocketApiUrl', {
      value: this.webSocketApi.apiUrl,
      description: 'WebSocket API URL for Web App connection',
    });

    new cdk.CfnOutput(this, 'SessionManagerFunctionArn', {
      value: this.sessionManagerFunction.functionArn,
      description: 'Session Manager Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'EventRouterFunctionArn', {
      value: this.eventRouterFunction.functionArn,
      description: 'Event Router Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'InsightsPublisherFunctionArn', {
      value: this.insightsPublisherFunction.functionArn,
      description: 'Insights Publisher Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'ConnectionsTableName', {
      value: this.webSocketApi.connectionsTable.tableName,
      description: 'DynamoDB table for WebSocket connections and sessions',
    });

    new cdk.CfnOutput(this, 'AgentCoreMemoryId', {
      value: this.agentCoreMemory.memoryStoreId,
      description: 'AgentCore Memory Store Identifier',
    });

    new cdk.CfnOutput(this, 'AgentCoreIdentityId', {
      value: this.agentCoreIdentity.identityStoreId,
      description: 'AgentCore Identity Store Identifier',
    });

    new cdk.CfnOutput(this, 'AgentCoreGatewayId', {
      value: this.agentCoreGateway.gatewayId,
      description: 'AgentCore Gateway Identifier',
    });

    new cdk.CfnOutput(this, 'AgentCoreDashboardUrl', {
      value: `https://console.aws.amazon.com/cloudwatch/home?region=${this.region}#dashboards:name=${this.agentCoreObservability.dashboard.dashboardName}`,
      description: 'AgentCore CloudWatch Dashboard URL',
    });

    new cdk.CfnOutput(this, 'SupervisorAgentFunctionArn', {
      value: this.supervisorAgent.function.functionArn,
      description: 'Supervisor Agent Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'ServiceDeskAgentFunctionArn', {
      value: this.serviceDeskAgent.function.functionArn,
      description: 'Service Desk Agent Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'KnowledgebaseAgentFunctionArn', {
      value: this.knowledgebaseAgent.function.functionArn,
      description: 'Knowledgebase Agent Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'CloudTrailLogBucket', {
      value: this.auditTrail.logBucket.bucketName,
      description: 'S3 bucket for CloudTrail audit logs',
    });

    new cdk.CfnOutput(this, 'CloudTrailLogGroup', {
      value: this.auditTrail.logGroup.logGroupName,
      description: 'CloudWatch Logs group for CloudTrail',
    });

    new cdk.CfnOutput(this, 'CloudTrailName', {
      value: this.auditTrail.trail.trailArn,
      description: 'CloudTrail trail ARN for audit logging',
    });

    new cdk.CfnOutput(this, 'CloudWatchInsightsUrl', {
      value: `https://console.aws.amazon.com/cloudwatch/home?region=${this.region}#logsV2:logs-insights$3FqueryDetail$3D~(end~0~start~-3600~timeType~'RELATIVE~unit~'seconds~editorString~'fields*20*40timestamp*2c*20eventName*2c*20userIdentity.principalId*2c*20sourceIPAddress*0a*7c*20filter*20eventType*20*3d*20*22AwsApiCall*22*0a*7c*20sort*20*40timestamp*20desc~isLiveTail~false~queryId~'${this.auditTrail.logGroup.logGroupName.replace(/\//g, '*2f')}~source~(~'${this.auditTrail.logGroup.logGroupName}))`,
      description: 'CloudWatch Insights URL for audit log queries',
    });

    new cdk.CfnOutput(this, 'CognitoUserPoolId', {
      value: this.operatorAuth.userPool.userPoolId,
      description: 'Cognito User Pool ID for operator authentication',
    });

    new cdk.CfnOutput(this, 'CognitoUserPoolClientId', {
      value: this.operatorAuth.userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID for Web App',
    });

    new cdk.CfnOutput(this, 'CognitoIdentityPoolId', {
      value: this.operatorAuth.identityPool.ref,
      description: 'Cognito Identity Pool ID',
    });

    new cdk.CfnOutput(this, 'CognitoJwtIssuer', {
      value: this.operatorAuth.getJwtIssuer(),
      description: 'JWT issuer URL for token validation',
    });

    new cdk.CfnOutput(this, 'AuthorizerFunctionArn', {
      value: this.authorizerFunction.functionArn,
      description: 'WebSocket Authorizer Lambda Function ARN',
    });

    new cdk.CfnOutput(this, 'MasterEncryptionKeyId', {
      value: this.dataEncryption.masterKey.keyId,
      description: 'KMS Master Encryption Key ID',
    });

    new cdk.CfnOutput(this, 'MasterEncryptionKeyArn', {
      value: this.dataEncryption.masterKey.keyArn,
      description: 'KMS Master Encryption Key ARN',
    });

    if (this.dataEncryption.callRecordingsBucket) {
      new cdk.CfnOutput(this, 'CallRecordingsBucket', {
        value: this.dataEncryption.callRecordingsBucket.bucketName,
        description: 'S3 bucket for encrypted call recordings',
      });
    }

    new cdk.CfnOutput(this, 'DataCleanupFunctionArn', {
      value: this.dataRetention.cleanupFunction.functionArn,
      description: 'Data cleanup Lambda function ARN',
    });

    new cdk.CfnOutput(this, 'GdprDeleteFunctionArn', {
      value: this.dataRetention.gdprDeleteFunction.functionArn,
      description: 'GDPR deletion Lambda function ARN',
    });

    new cdk.CfnOutput(this, 'DataRetentionPeriod', {
      value: `${config.agentCore.memoryRetentionDays} days`,
      description: 'Data retention period',
    });
  }
}
