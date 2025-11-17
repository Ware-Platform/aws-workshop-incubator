import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as path from 'path';
import { Construct } from 'constructs';

export interface DataRetentionProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * DynamoDB table for connections/sessions
   */
  connectionsTable: dynamodb.ITable;

  /**
   * AgentCore Memory Store ID
   */
  agentCoreMemoryId: string;

  /**
   * S3 bucket for call recordings (optional)
   */
  callRecordingsBucket?: s3.IBucket;

  /**
   * Retention period in days
   * @default 90
   */
  retentionDays?: number;

  /**
   * Schedule for cleanup job (cron expression)
   * @default 'cron(0 2 * * ? *)' (daily at 2 AM UTC)
   */
  cleanupSchedule?: string;
}

/**
 * Construct for data retention and deletion policies
 * 
 * This construct creates:
 * - Lambda function for automated data cleanup
 * - EventBridge rule to run cleanup on schedule
 * - Lambda function for GDPR-compliant deletion API
 */
export class DataRetention extends Construct {
  public readonly cleanupFunction: lambda.IFunction;
  public readonly gdprDeleteFunction: lambda.IFunction;
  public readonly cleanupRule: events.Rule;

  constructor(scope: Construct, id: string, props: DataRetentionProps) {
    super(scope, id);

    const {
      environment,
      connectionsTable,
      agentCoreMemoryId,
      callRecordingsBucket,
      retentionDays = 90,
      cleanupSchedule = 'cron(0 2 * * ? *)', // Daily at 2 AM UTC
    } = props;

    // Create Lambda function for automated data cleanup
    this.cleanupFunction = new nodejs.NodejsFunction(this, 'DataCleanupFunction', {
      functionName: `${environment}-data-cleanup`,
      entry: path.join(__dirname, '../../../lambdas/src/data-cleanup/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: cdk.Duration.minutes(15),
      environment: {
        ENVIRONMENT: environment,
        LOG_LEVEL: 'INFO',
        CONNECTIONS_TABLE_NAME: connectionsTable.tableName,
        AGENTCORE_MEMORY_ID: agentCoreMemoryId,
        CALL_RECORDINGS_BUCKET: callRecordingsBucket?.bucketName || '',
        RETENTION_DAYS: retentionDays.toString(),
      },
      logRetention: logs.RetentionDays.ONE_MONTH,
      description: 'Automated data cleanup for expired sessions and recordings',
      bundling: {
        externalModules: [],
        nodeModules: ['@aws-sdk/client-dynamodb', '@aws-sdk/client-bedrock-agent', '@aws-sdk/client-s3'],
      },
    });

    // Grant permissions to cleanup function
    connectionsTable.grantReadWriteData(this.cleanupFunction);

    // Grant permissions for AgentCore Memory
    this.cleanupFunction.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:DeleteAgentMemory',
          'bedrock:ListAgentMemories',
          'bedrock:GetAgentMemory',
        ],
        resources: [
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-memory/*`,
        ],
      })
    );

    // Grant permissions for S3 call recordings if bucket exists
    if (callRecordingsBucket) {
      callRecordingsBucket.grantReadWrite(this.cleanupFunction);
      callRecordingsBucket.grantDelete(this.cleanupFunction);
    }

    // Create EventBridge rule to run cleanup on schedule
    this.cleanupRule = new events.Rule(this, 'DataCleanupSchedule', {
      ruleName: `${environment}-data-cleanup-schedule`,
      description: `Scheduled data cleanup for ${environment} environment`,
      schedule: events.Schedule.expression(cleanupSchedule),
      enabled: true,
    });

    // Add Lambda function as target
    this.cleanupRule.addTarget(
      new targets.LambdaFunction(this.cleanupFunction, {
        retryAttempts: 2,
      })
    );

    // Create Lambda function for GDPR-compliant deletion
    this.gdprDeleteFunction = new nodejs.NodejsFunction(this, 'GdprDeleteFunction', {
      functionName: `${environment}-gdpr-delete`,
      entry: path.join(__dirname, '../../../lambdas/src/data-cleanup/index.ts'),
      handler: 'gdprDeleteHandler',
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.minutes(5),
      environment: {
        ENVIRONMENT: environment,
        LOG_LEVEL: 'INFO',
        CONNECTIONS_TABLE_NAME: connectionsTable.tableName,
        AGENTCORE_MEMORY_ID: agentCoreMemoryId,
        CALL_RECORDINGS_BUCKET: callRecordingsBucket?.bucketName || '',
      },
      logRetention: logs.RetentionDays.ONE_YEAR, // Keep GDPR deletion logs longer
      description: 'GDPR-compliant data deletion API',
      bundling: {
        externalModules: [],
        nodeModules: ['@aws-sdk/client-dynamodb', '@aws-sdk/client-bedrock-agent', '@aws-sdk/client-s3'],
      },
    });

    // Grant permissions to GDPR delete function
    connectionsTable.grantReadWriteData(this.gdprDeleteFunction);

    this.gdprDeleteFunction.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:DeleteAgentMemory',
          'bedrock:GetAgentMemory',
        ],
        resources: [
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-memory/*`,
        ],
      })
    );

    if (callRecordingsBucket) {
      callRecordingsBucket.grantReadWrite(this.gdprDeleteFunction);
      callRecordingsBucket.grantDelete(this.gdprDeleteFunction);
    }

    // Create Lambda function URL for GDPR deletion API (optional)
    const gdprFunctionUrl = this.gdprDeleteFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.AWS_IAM,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ['Content-Type', 'Authorization'],
      },
    });

    // Stack outputs
    new cdk.CfnOutput(this, 'CleanupFunctionArn', {
      value: this.cleanupFunction.functionArn,
      description: 'Data cleanup Lambda function ARN',
      exportName: `${environment}-cleanup-function-arn`,
    });

    new cdk.CfnOutput(this, 'GdprDeleteFunctionArn', {
      value: this.gdprDeleteFunction.functionArn,
      description: 'GDPR deletion Lambda function ARN',
      exportName: `${environment}-gdpr-delete-function-arn`,
    });

    new cdk.CfnOutput(this, 'GdprDeleteFunctionUrl', {
      value: gdprFunctionUrl.url,
      description: 'GDPR deletion API endpoint',
    });

    new cdk.CfnOutput(this, 'RetentionPeriodDays', {
      value: retentionDays.toString(),
      description: 'Data retention period in days',
    });

    new cdk.CfnOutput(this, 'CleanupSchedule', {
      value: cleanupSchedule,
      description: 'Cleanup job schedule (cron expression)',
    });

    // Add tags
    cdk.Tags.of(this.cleanupFunction).add('Environment', environment);
    cdk.Tags.of(this.cleanupFunction).add('Component', 'DataRetention');
    cdk.Tags.of(this.gdprDeleteFunction).add('Environment', environment);
    cdk.Tags.of(this.gdprDeleteFunction).add('Component', 'GDPR');
  }

  /**
   * Grant a principal permission to invoke the GDPR deletion function
   */
  public grantGdprDelete(grantee: iam.IGrantable): iam.Grant {
    return this.gdprDeleteFunction.grantInvoke(grantee);
  }
}
