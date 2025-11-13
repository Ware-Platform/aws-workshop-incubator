import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as kinesis from 'aws-cdk-lib/aws-kinesis';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { KinesisEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';

export interface TranscribeAnalyticsProps {
  /**
   * Lambda function to process transcription events
   */
  transcriptionHandlerFunction: lambda.IFunction;

  /**
   * Custom vocabulary name for technical terms
   */
  vocabularyName?: string;

  /**
   * Enable speaker diarization
   */
  enableSpeakerDiarization?: boolean;

  /**
   * Enable sentiment analysis
   */
  enableSentimentAnalysis?: boolean;

  /**
   * Language code for transcription
   */
  languageCode?: string;
}

/**
 * CDK Construct for Amazon Transcribe Call Analytics configuration
 * Handles real-time transcription with speaker diarization and custom vocabulary
 */
export class TranscribeAnalytics extends Construct {
  public readonly vocabulary: cdk.CfnResource;
  public readonly callAnalyticsCategory: cdk.CfnResource;
  public readonly dataStream: kinesis.Stream;
  public readonly transcriptionBucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: TranscribeAnalyticsProps) {
    super(scope, id);

    const languageCode = props.languageCode || 'en-US';
    const vocabularyName = props.vocabularyName || 'ServiceDeskVocabulary';

    // Create S3 bucket for transcription output and vocabulary files
    this.transcriptionBucket = new s3.Bucket(this, 'TranscriptionBucket', {
      bucketName: `${cdk.Stack.of(this).account}-transcribe-analytics-${cdk.Stack.of(this).region}`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [
        {
          id: 'DeleteOldTranscriptions',
          enabled: true,
          expiration: cdk.Duration.days(90),
        },
      ],
    });

    // Create custom vocabulary for technical terms
    this.vocabulary = this.createCustomVocabulary(vocabularyName, languageCode);

    // Create Kinesis Data Stream for real-time transcription events
    this.dataStream = new kinesis.Stream(this, 'TranscriptionStream', {
      streamName: `${cdk.Stack.of(this).stackName}-transcription-stream`,
      shardCount: 1,
      retentionPeriod: cdk.Duration.hours(24),
      encryption: kinesis.StreamEncryption.MANAGED,
    });

    // Grant Lambda permission to read from Kinesis stream
    this.dataStream.grantRead(props.transcriptionHandlerFunction);

    // Add Kinesis as event source for Lambda
    const kinesisEventSource = new KinesisEventSource(this.dataStream, {
      startingPosition: lambda.StartingPosition.LATEST,
      batchSize: 10,
      maxBatchingWindow: cdk.Duration.seconds(1),
      retryAttempts: 3,
    });
    props.transcriptionHandlerFunction.addEventSource(kinesisEventSource);

    // Create Call Analytics category for issue detection
    this.callAnalyticsCategory = this.createCallAnalyticsCategory();

    // Create IAM role for Transcribe to write to Kinesis
    const transcribeRole = new iam.Role(this, 'TranscribeStreamingRole', {
      assumedBy: new iam.ServicePrincipal('transcribe.amazonaws.com'),
      description: 'Role for Transcribe to write streaming results to Kinesis',
    });

    this.dataStream.grantWrite(transcribeRole);
    this.transcriptionBucket.grantReadWrite(transcribeRole);

    // Grant Connect permission to start Transcribe streaming
    const connectRole = new iam.Role(this, 'ConnectTranscribeRole', {
      assumedBy: new iam.ServicePrincipal('connect.amazonaws.com'),
      description: 'Role for Connect to start Transcribe streaming',
    });

    connectRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'transcribe:StartStreamTranscription',
          'transcribe:StartCallAnalyticsStreamTranscription',
        ],
        resources: ['*'],
      })
    );

    // Outputs
    new cdk.CfnOutput(this, 'TranscriptionStreamArn', {
      value: this.dataStream.streamArn,
      description: 'Kinesis Data Stream ARN for transcription events',
      exportName: `${cdk.Stack.of(this).stackName}-TranscriptionStreamArn`,
    });

    new cdk.CfnOutput(this, 'VocabularyName', {
      value: this.vocabulary.ref,
      description: 'Custom vocabulary name for Transcribe',
    });

    new cdk.CfnOutput(this, 'TranscriptionBucketName', {
      value: this.transcriptionBucket.bucketName,
      description: 'S3 bucket for transcription output',
    });
  }

  /**
   * Create custom vocabulary with technical terms
   */
  private createCustomVocabulary(
    vocabularyName: string,
    languageCode: string
  ): cdk.CfnResource {
    // Technical terms commonly used in service desk calls
    const phrases = [
      'laptop',
      'desktop',
      'ticket',
      'HaloPSA',
      'Halo PSA',
      'Confluence',
      'VPN',
      'WiFi',
      'Wi-Fi',
      'password',
      'username',
      'login',
      'log in',
      'printer',
      'scanner',
      'monitor',
      'keyboard',
      'mouse',
      'headset',
      'webcam',
      'Microsoft Teams',
      'Outlook',
      'Excel',
      'PowerPoint',
      'OneDrive',
      'SharePoint',
      'Azure',
      'Active Directory',
      'multi-factor authentication',
      'MFA',
      'two-factor',
      'reset password',
      'unlock account',
      'software update',
      'patch',
      'antivirus',
      'firewall',
      'bandwidth',
      'latency',
      'connectivity',
      'remote desktop',
      'RDP',
      'SSH',
      'API',
      'database',
      'server',
      'cloud',
      'backup',
      'restore',
      'encryption',
      'SSL',
      'certificate',
      'domain',
      'IP address',
      'subnet',
      'router',
      'switch',
      'ethernet',
      'USB',
      'HDMI',
      'DisplayPort',
      'Bluetooth',
      'mobile device',
      'smartphone',
      'tablet',
      'iOS',
      'Android',
      'Windows',
      'macOS',
      'Linux',
    ];

    const vocabulary = new cdk.CfnResource(this, 'CustomVocabulary', {
      type: 'AWS::Transcribe::Vocabulary',
      properties: {
        VocabularyName: vocabularyName,
        LanguageCode: languageCode,
        Phrases: phrases,
      },
    });

    return vocabulary;
  }

  /**
   * Create Call Analytics category for detecting common issues
   */
  private createCallAnalyticsCategory(): cdk.CfnResource {
    const category = new cdk.CfnResource(this, 'IssueDetectionCategory', {
      type: 'AWS::Transcribe::CallAnalyticsCategory',
      properties: {
        CategoryName: 'TechnicalIssueDetection',
        Rules: [
          {
            TranscriptFilter: {
              TranscriptFilterType: 'EXACT',
              Targets: [
                'not working',
                'broken',
                'error',
                'problem',
                'issue',
                'help',
                'cannot',
                "can't",
                'unable',
                'failed',
              ],
              ParticipantRole: 'CUSTOMER',
            },
          },
        ],
      },
    });

    return category;
  }

  /**
   * Grant permissions to a role to use Transcribe with this configuration
   */
  public grantTranscribePermissions(role: iam.IRole): void {
    role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'transcribe:StartStreamTranscription',
          'transcribe:StartCallAnalyticsStreamTranscription',
          'transcribe:GetVocabulary',
        ],
        resources: ['*'],
      })
    );

    this.dataStream.grantWrite(role);
    this.transcriptionBucket.grantReadWrite(role);
  }
}
