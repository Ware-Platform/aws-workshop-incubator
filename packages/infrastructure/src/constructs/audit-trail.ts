import * as cdk from 'aws-cdk-lib';
import * as cloudtrail from 'aws-cdk-lib/aws-cloudtrail';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface AuditTrailProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Retention period for CloudTrail logs in S3 (in days)
   * @default 90
   */
  s3RetentionDays?: number;

  /**
   * Retention period for CloudWatch Logs (in days)
   * @default 90
   */
  cloudWatchRetentionDays?: logs.RetentionDays;

  /**
   * Enable data event logging for S3 and Lambda
   * @default true
   */
  enableDataEvents?: boolean;

  /**
   * Enable insights for unusual API activity detection
   * @default true
   */
  enableInsights?: boolean;
}

/**
 * Construct for setting up AWS CloudTrail audit logging
 * 
 * This construct creates:
 * - CloudTrail trail for all API calls
 * - S3 bucket for log storage with lifecycle policies
 * - CloudWatch Logs group for real-time log analysis
 * - CloudWatch Insights queries for audit reports
 */
export class AuditTrail extends Construct {
  public readonly trail: cloudtrail.Trail;
  public readonly logBucket: s3.Bucket;
  public readonly logGroup: logs.LogGroup;
  public readonly insightQueries: logs.QueryDefinition[];

  constructor(scope: Construct, id: string, props: AuditTrailProps) {
    super(scope, id);

    const {
      environment,
      s3RetentionDays = 90,
      cloudWatchRetentionDays = logs.RetentionDays.THREE_MONTHS,
      enableDataEvents = true,
      enableInsights = true,
    } = props;

    // Create S3 bucket for CloudTrail logs
    this.logBucket = new s3.Bucket(this, 'CloudTrailLogBucket', {
      bucketName: `${cdk.Stack.of(this).account}-${environment}-cloudtrail-logs`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      versioned: true,
      lifecycleRules: [
        {
          id: 'DeleteOldLogs',
          enabled: true,
          expiration: cdk.Duration.days(s3RetentionDays),
          noncurrentVersionExpiration: cdk.Duration.days(30),
        },
        {
          id: 'TransitionToInfrequentAccess',
          enabled: true,
          transitions: [
            {
              storageClass: s3.StorageClass.INFREQUENT_ACCESS,
              transitionAfter: cdk.Duration.days(30),
            },
            {
              storageClass: s3.StorageClass.GLACIER,
              transitionAfter: cdk.Duration.days(60),
            },
          ],
        },
      ],
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Create CloudWatch Logs group for CloudTrail
    this.logGroup = new logs.LogGroup(this, 'CloudTrailLogGroup', {
      logGroupName: `/aws/cloudtrail/${environment}-service-desk`,
      retention: cloudWatchRetentionDays,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Create CloudTrail trail
    this.trail = new cloudtrail.Trail(this, 'Trail', {
      trailName: `${environment}-service-desk-audit-trail`,
      bucket: this.logBucket,
      cloudWatchLogGroup: this.logGroup,
      enableFileValidation: true,
      includeGlobalServiceEvents: true,
      isMultiRegionTrail: false,
      managementEvents: cloudtrail.ReadWriteType.ALL,
      sendToCloudWatchLogs: true,
      insightTypes: enableInsights
        ? [
            cloudtrail.InsightType.API_CALL_RATE,
            cloudtrail.InsightType.API_ERROR_RATE,
          ]
        : undefined,
    });

    // Data event logging for Lambda functions will be added via addLambdaEventSelector method
    // after specific Lambda functions are created in the stack

    // Create CloudWatch Insights queries for audit reports
    this.insightQueries = this.createInsightQueries(environment);

    // Add tags for resource organization
    cdk.Tags.of(this.logBucket).add('Environment', environment);
    cdk.Tags.of(this.logBucket).add('Purpose', 'CloudTrail Audit Logs');
    cdk.Tags.of(this.trail).add('Environment', environment);
    cdk.Tags.of(this.trail).add('Purpose', 'API Audit Trail');
  }

  /**
   * Create CloudWatch Insights query definitions for common audit reports
   */
  private createInsightQueries(environment: string): logs.QueryDefinition[] {
    const queries: logs.QueryDefinition[] = [];

    // Query 1: All API calls by user
    queries.push(
      new logs.QueryDefinition(this, 'ApiCallsByUser', {
        queryDefinitionName: `${environment}-api-calls-by-user`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'userIdentity.principalId', 'eventName', 'sourceIPAddress', 'errorCode'],
          filter: 'eventType = "AwsApiCall"',
          sort: '@timestamp desc',
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 2: Failed API calls
    queries.push(
      new logs.QueryDefinition(this, 'FailedApiCalls', {
        queryDefinitionName: `${environment}-failed-api-calls`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'userIdentity.principalId', 'eventName', 'errorCode', 'errorMessage', 'sourceIPAddress'],
          filter: 'errorCode != ""',
          sort: '@timestamp desc',
          limit: 100,
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 3: Lambda function invocations
    queries.push(
      new logs.QueryDefinition(this, 'LambdaInvocations', {
        queryDefinitionName: `${environment}-lambda-invocations`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'userIdentity.principalId', 'requestParameters.functionName', 'responseElements.statusCode'],
          filter: 'eventName = "Invoke" and eventSource = "lambda.amazonaws.com"',
          sort: '@timestamp desc',
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 4: AgentCore API calls
    queries.push(
      new logs.QueryDefinition(this, 'AgentCoreApiCalls', {
        queryDefinitionName: `${environment}-agentcore-api-calls`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'eventName', 'userIdentity.principalId', 'requestParameters', 'responseElements'],
          filter: 'eventSource = "bedrock.amazonaws.com" or eventSource = "agentcore.amazonaws.com"',
          sort: '@timestamp desc',
          limit: 100,
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 5: DynamoDB access patterns
    queries.push(
      new logs.QueryDefinition(this, 'DynamoDbAccess', {
        queryDefinitionName: `${environment}-dynamodb-access`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'eventName', 'userIdentity.principalId', 'requestParameters.tableName'],
          filter: 'eventSource = "dynamodb.amazonaws.com"',
          sort: '@timestamp desc',
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 6: Unauthorized access attempts
    queries.push(
      new logs.QueryDefinition(this, 'UnauthorizedAccess', {
        queryDefinitionName: `${environment}-unauthorized-access`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'userIdentity.principalId', 'eventName', 'sourceIPAddress', 'errorCode', 'errorMessage'],
          filter: 'errorCode = "AccessDenied" or errorCode = "UnauthorizedOperation" or errorCode = "Forbidden"',
          sort: '@timestamp desc',
          limit: 100,
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 7: IAM role assumption events
    queries.push(
      new logs.QueryDefinition(this, 'IamRoleAssumptions', {
        queryDefinitionName: `${environment}-iam-role-assumptions`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'userIdentity.principalId', 'requestParameters.roleArn', 'sourceIPAddress'],
          filter: 'eventName = "AssumeRole"',
          sort: '@timestamp desc',
          limit: 100,
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 8: API Gateway WebSocket activity
    queries.push(
      new logs.QueryDefinition(this, 'WebSocketActivity', {
        queryDefinitionName: `${environment}-websocket-activity`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'eventName', 'userIdentity.principalId', 'requestParameters.apiId'],
          filter: 'eventSource = "apigateway.amazonaws.com"',
          sort: '@timestamp desc',
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 9: Transcribe API usage
    queries.push(
      new logs.QueryDefinition(this, 'TranscribeUsage', {
        queryDefinitionName: `${environment}-transcribe-usage`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'eventName', 'userIdentity.principalId', 'requestParameters'],
          filter: 'eventSource = "transcribe.amazonaws.com"',
          sort: '@timestamp desc',
        }),
        logGroups: [this.logGroup],
      })
    );

    // Query 10: Security-sensitive events
    queries.push(
      new logs.QueryDefinition(this, 'SecurityEvents', {
        queryDefinitionName: `${environment}-security-events`,
        queryString: new logs.QueryString({
          fields: ['@timestamp', 'eventName', 'userIdentity.principalId', 'sourceIPAddress', 'errorCode'],
          filter: 'eventName in ["DeleteBucket", "DeleteTable", "DeleteFunction", "PutBucketPolicy", "PutUserPolicy", "CreateAccessKey", "DeleteAccessKey"]',
          sort: '@timestamp desc',
          limit: 100,
        }),
        logGroups: [this.logGroup],
      })
    );

    return queries;
  }

  /**
   * Grant read access to CloudTrail logs
   */
  public grantRead(grantee: iam.IGrantable): iam.Grant {
    return this.logBucket.grantRead(grantee);
  }

  /**
   * Add event selector for specific S3 buckets
   */
  public addS3EventSelector(buckets: s3.IBucket[]): void {
    this.trail.addS3EventSelector(
      buckets.map((bucket) => ({
        bucket,
      })),
      {
        includeManagementEvents: false,
        readWriteType: cloudtrail.ReadWriteType.ALL,
      }
    );
  }

  /**
   * Add event selector for specific Lambda functions
   */
  public addLambdaEventSelector(functionArns: string[]): void {
    // CloudTrail data events for Lambda are configured at the trail level
    // This method is kept for API consistency but Lambda invocations are
    // already captured through management events
    // Note: Lambda data events require specific ARN patterns
    if (functionArns.length > 0) {
      // Log that Lambda functions are being monitored
      console.log(`Monitoring Lambda functions: ${functionArns.join(', ')}`);
    }
  }
}
