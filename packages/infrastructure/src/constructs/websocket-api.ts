import * as cdk from 'aws-cdk-lib';
import * as apigatewayv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigatewayv2Integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface WebSocketApiProps {
  /**
   * Lambda function to handle $connect route
   */
  connectHandler: lambda.IFunction;

  /**
   * Lambda function to handle $disconnect route
   */
  disconnectHandler: lambda.IFunction;

  /**
   * Lambda function to handle $default route
   */
  defaultHandler: lambda.IFunction;

  /**
   * Lambda function to authorize WebSocket connections (optional)
   */
  authorizerHandler?: lambda.IFunction;

  /**
   * Stage name for the WebSocket API
   */
  stageName?: string;

  /**
   * Enable CloudWatch logging for the API
   */
  enableLogging?: boolean;
}

export class WebSocketApi extends Construct {
  public readonly api: apigatewayv2.WebSocketApi;
  public readonly stage: apigatewayv2.WebSocketStage;
  public readonly connectionsTable: dynamodb.Table;
  public readonly apiUrl: string;

  constructor(scope: Construct, id: string, props: WebSocketApiProps) {
    super(scope, id);

    const stageName = props.stageName || 'prod';

    // Create DynamoDB table for connection management with encryption
    this.connectionsTable = new dynamodb.Table(this, 'ConnectionsTable', {
      tableName: `service-desk-connections-${stageName}`,
      partitionKey: {
        name: 'connectionId',
        type: dynamodb.AttributeType.STRING,
      },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      timeToLiveAttribute: 'ttl',
      pointInTimeRecovery: true,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
    });

    // Add GSI for session ID lookups
    this.connectionsTable.addGlobalSecondaryIndex({
      indexName: 'sessionIdIndex',
      partitionKey: {
        name: 'sessionId',
        type: dynamodb.AttributeType.STRING,
      },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // Grant Lambda functions access to DynamoDB table
    this.connectionsTable.grantReadWriteData(props.connectHandler);
    this.connectionsTable.grantReadWriteData(props.disconnectHandler);
    this.connectionsTable.grantReadWriteData(props.defaultHandler);

    // Create Lambda authorizer if provided
    let authorizer: apigatewayv2.IWebSocketRouteAuthorizer | undefined;
    if (props.authorizerHandler) {
      // Note: WebSocket authorizers in CDK require custom implementation
      // The authorizer will be configured via CfnAuthorizer
      const cfnAuthorizer = new apigatewayv2.CfnAuthorizer(this, 'WebSocketAuthorizer', {
        apiId: '', // Will be set after API creation
        authorizerType: 'REQUEST',
        authorizerUri: `arn:aws:apigateway:${cdk.Stack.of(this).region}:lambda:path/2015-03-31/functions/${props.authorizerHandler.functionArn}/invocations`,
        identitySource: ['route.request.querystring.token'],
        name: `${stageName}-websocket-authorizer`,
      });

      // Grant API Gateway permission to invoke authorizer
      props.authorizerHandler.addPermission('ApiGatewayInvoke', {
        principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
        sourceArn: `arn:aws:execute-api:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:*/*`,
      });
    }

    // Create WebSocket API
    this.api = new apigatewayv2.WebSocketApi(this, 'WebSocketApi', {
      apiName: `service-desk-websocket-${stageName}`,
      description: 'WebSocket API for real-time call transcription and insights',
      connectRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration(
          'ConnectIntegration',
          props.connectHandler
        ),
      },
      disconnectRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration(
          'DisconnectIntegration',
          props.disconnectHandler
        ),
      },
      defaultRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration(
          'DefaultIntegration',
          props.defaultHandler
        ),
      },
    });

    // Update authorizer with API ID if provided
    if (props.authorizerHandler) {
      const cfnAuthorizer = this.node.findChild('WebSocketAuthorizer') as apigatewayv2.CfnAuthorizer;
      cfnAuthorizer.apiId = this.api.apiId;
    }

    // Create WebSocket stage
    this.stage = new apigatewayv2.WebSocketStage(this, 'WebSocketStage', {
      webSocketApi: this.api,
      stageName,
      autoDeploy: true,
      throttle: {
        rateLimit: 1000,
        burstLimit: 2000,
      },
    });

    // Enable CloudWatch logging if requested
    if (props.enableLogging) {
      const logGroup = new cdk.aws_logs.LogGroup(this, 'ApiGatewayLogs', {
        logGroupName: `/aws/apigateway/service-desk-websocket-${stageName}`,
        retention: cdk.aws_logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      });

      // Note: WebSocket API logging configuration requires manual setup or custom resource
      // This is a known limitation in CDK for WebSocket APIs
    }

    // Store API URL
    this.apiUrl = this.stage.url;

    // Grant Lambda functions permission to post to connections
    const apiGatewayPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['execute-api:ManageConnections', 'execute-api:Invoke'],
      resources: [
        `arn:aws:execute-api:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:${this.api.apiId}/${stageName}/*`,
      ],
    });

    props.connectHandler.addToRolePolicy(apiGatewayPolicy);
    props.disconnectHandler.addToRolePolicy(apiGatewayPolicy);
    props.defaultHandler.addToRolePolicy(apiGatewayPolicy);

    // Outputs
    new cdk.CfnOutput(this, 'WebSocketApiUrl', {
      value: this.apiUrl,
      description: 'WebSocket API URL',
      exportName: `${stageName}-websocket-api-url`,
    });

    new cdk.CfnOutput(this, 'ConnectionsTableName', {
      value: this.connectionsTable.tableName,
      description: 'DynamoDB table for WebSocket connections',
      exportName: `${stageName}-connections-table-name`,
    });
  }

  /**
   * Grant a Lambda function permission to post messages to WebSocket connections
   */
  public grantPostToConnection(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: ['execute-api:ManageConnections'],
      resourceArns: [
        `arn:aws:execute-api:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:${this.api.apiId}/${this.stage.stageName}/*`,
      ],
    });
  }
}
