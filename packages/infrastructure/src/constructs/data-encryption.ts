import * as cdk from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface DataEncryptionProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Enable automatic key rotation
   * @default true
   */
  enableKeyRotation?: boolean;

  /**
   * Key retention period in days after deletion
   * @default 30
   */
  keyDeletionWindowDays?: number;
}

/**
 * Construct for centralized data encryption configuration
 * 
 * This construct creates:
 * - KMS Customer Managed Key (CMK) for data encryption
 * - Key policies for service access
 * - S3 bucket for encrypted call recordings (if needed)
 */
export class DataEncryption extends Construct {
  public readonly masterKey: kms.Key;
  public readonly callRecordingsBucket?: s3.Bucket;

  constructor(scope: Construct, id: string, props: DataEncryptionProps) {
    super(scope, id);

    const {
      environment,
      enableKeyRotation = true,
      keyDeletionWindowDays = 30,
    } = props;

    // Create KMS Customer Managed Key for data encryption
    this.masterKey = new kms.Key(this, 'MasterEncryptionKey', {
      description: `Master encryption key for ${environment} service desk data`,
      enableKeyRotation,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      pendingWindow: cdk.Duration.days(keyDeletionWindowDays),
      alias: `${environment}-service-desk-master-key`,
    });

    // Add key policy for AWS services
    this.masterKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AllowAWSServices',
        effect: iam.Effect.ALLOW,
        principals: [
          new iam.ServicePrincipal('dynamodb.amazonaws.com'),
          new iam.ServicePrincipal('s3.amazonaws.com'),
          new iam.ServicePrincipal('lambda.amazonaws.com'),
          new iam.ServicePrincipal('logs.amazonaws.com'),
          new iam.ServicePrincipal('bedrock.amazonaws.com'),
          new iam.ServicePrincipal('transcribe.amazonaws.com'),
        ],
        actions: [
          'kms:Decrypt',
          'kms:Encrypt',
          'kms:GenerateDataKey',
          'kms:DescribeKey',
        ],
        resources: ['*'],
        conditions: {
          StringEquals: {
            'kms:ViaService': [
              `dynamodb.${cdk.Stack.of(this).region}.amazonaws.com`,
              `s3.${cdk.Stack.of(this).region}.amazonaws.com`,
              `lambda.${cdk.Stack.of(this).region}.amazonaws.com`,
              `logs.${cdk.Stack.of(this).region}.amazonaws.com`,
              `bedrock.${cdk.Stack.of(this).region}.amazonaws.com`,
              `transcribe.${cdk.Stack.of(this).region}.amazonaws.com`,
            ],
          },
        },
      })
    );

    // Add key policy for CloudWatch Logs
    this.masterKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AllowCloudWatchLogs',
        effect: iam.Effect.ALLOW,
        principals: [
          new iam.ServicePrincipal(`logs.${cdk.Stack.of(this).region}.amazonaws.com`),
        ],
        actions: [
          'kms:Encrypt',
          'kms:Decrypt',
          'kms:ReEncrypt*',
          'kms:GenerateDataKey*',
          'kms:CreateGrant',
          'kms:DescribeKey',
        ],
        resources: ['*'],
        conditions: {
          ArnLike: {
            'kms:EncryptionContext:aws:logs:arn': `arn:aws:logs:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:log-group:*`,
          },
        },
      })
    );

    // Create S3 bucket for call recordings with encryption (optional feature)
    // Only create if call recording is enabled
    const enableCallRecording = process.env.ENABLE_CALL_RECORDING === 'true';
    
    if (enableCallRecording) {
      this.callRecordingsBucket = new s3.Bucket(this, 'CallRecordingsBucket', {
        bucketName: `${cdk.Stack.of(this).account}-${environment}-call-recordings`,
        encryption: s3.BucketEncryption.KMS,
        encryptionKey: this.masterKey,
        blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
        versioned: true,
        lifecycleRules: [
          {
            id: 'DeleteOldRecordings',
            enabled: true,
            expiration: cdk.Duration.days(90),
            noncurrentVersionExpiration: cdk.Duration.days(30),
          },
          {
            id: 'TransitionToGlacier',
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
        enforceSSL: true,
        serverAccessLogsPrefix: 'access-logs/',
      });

      // Add bucket policy to enforce encryption
      this.callRecordingsBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: 'DenyUnencryptedObjectUploads',
          effect: iam.Effect.DENY,
          principals: [new iam.AnyPrincipal()],
          actions: ['s3:PutObject'],
          resources: [`${this.callRecordingsBucket.bucketArn}/*`],
          conditions: {
            StringNotEquals: {
              's3:x-amz-server-side-encryption': 'aws:kms',
            },
          },
        })
      );

      // Add bucket policy to enforce TLS
      this.callRecordingsBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: 'DenyInsecureTransport',
          effect: iam.Effect.DENY,
          principals: [new iam.AnyPrincipal()],
          actions: ['s3:*'],
          resources: [
            this.callRecordingsBucket.bucketArn,
            `${this.callRecordingsBucket.bucketArn}/*`,
          ],
          conditions: {
            Bool: {
              'aws:SecureTransport': 'false',
            },
          },
        })
      );
    }

    // Stack outputs
    new cdk.CfnOutput(this, 'MasterKeyId', {
      value: this.masterKey.keyId,
      description: 'KMS Master Encryption Key ID',
      exportName: `${environment}-master-key-id`,
    });

    new cdk.CfnOutput(this, 'MasterKeyArn', {
      value: this.masterKey.keyArn,
      description: 'KMS Master Encryption Key ARN',
      exportName: `${environment}-master-key-arn`,
    });

    if (this.callRecordingsBucket) {
      new cdk.CfnOutput(this, 'CallRecordingsBucketName', {
        value: this.callRecordingsBucket.bucketName,
        description: 'S3 bucket for encrypted call recordings',
        exportName: `${environment}-call-recordings-bucket`,
      });

      new cdk.CfnOutput(this, 'CallRecordingsBucketArn', {
        value: this.callRecordingsBucket.bucketArn,
        description: 'S3 bucket ARN for call recordings',
      });
    }

    // Add tags
    cdk.Tags.of(this.masterKey).add('Environment', environment);
    cdk.Tags.of(this.masterKey).add('Component', 'DataEncryption');
    cdk.Tags.of(this.masterKey).add('ManagedBy', 'CDK');

    if (this.callRecordingsBucket) {
      cdk.Tags.of(this.callRecordingsBucket).add('Environment', environment);
      cdk.Tags.of(this.callRecordingsBucket).add('Component', 'CallRecordings');
      cdk.Tags.of(this.callRecordingsBucket).add('DataClassification', 'Confidential');
    }
  }

  /**
   * Grant a principal permission to use the encryption key
   */
  public grantEncryptDecrypt(grantee: iam.IGrantable): iam.Grant {
    return this.masterKey.grantEncryptDecrypt(grantee);
  }

  /**
   * Grant a principal permission to read from call recordings bucket
   */
  public grantCallRecordingsRead(grantee: iam.IGrantable): iam.Grant | undefined {
    return this.callRecordingsBucket?.grantRead(grantee);
  }

  /**
   * Grant a principal permission to write to call recordings bucket
   */
  public grantCallRecordingsWrite(grantee: iam.IGrantable): iam.Grant | undefined {
    return this.callRecordingsBucket?.grantWrite(grantee);
  }
}
