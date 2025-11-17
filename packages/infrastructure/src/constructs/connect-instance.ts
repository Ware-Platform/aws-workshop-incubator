import * as cdk from 'aws-cdk-lib';
import * as connect from 'aws-cdk-lib/aws-connect';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ConnectInstanceProps {
  /**
   * Alias for the Connect instance
   */
  instanceAlias: string;

  /**
   * Lambda function to invoke when call is answered
   */
  callHandlerFunction: lambda.IFunction;

  /**
   * Enable inbound calls
   */
  inboundCallsEnabled?: boolean;

  /**
   * Enable outbound calls
   */
  outboundCallsEnabled?: boolean;

  /**
   * Enable contact flow logs
   */
  contactFlowLogsEnabled?: boolean;
}

/**
 * CDK Construct for Amazon Connect instance with call flow configuration
 */
export class ConnectInstance extends Construct {
  public readonly instance: connect.CfnInstance;
  public readonly instanceArn: string;
  public readonly instanceId: string;
  public readonly contactFlow: connect.CfnContactFlow;
  public readonly queue: connect.CfnQueue;
  public readonly routingProfile: connect.CfnRoutingProfile;

  constructor(scope: Construct, id: string, props: ConnectInstanceProps) {
    super(scope, id);

    // Create Amazon Connect instance
    this.instance = new connect.CfnInstance(this, 'Instance', {
      identityManagementType: 'CONNECT_MANAGED',
      instanceAlias: props.instanceAlias,
      attributes: {
        inboundCalls: props.inboundCallsEnabled ?? true,
        outboundCalls: props.outboundCallsEnabled ?? false,
        contactflowLogs: props.contactFlowLogsEnabled ?? true,
        // Enable streaming for Transcribe integration
        contactLens: true,
        autoResolveBestVoices: true,
        useCustomTtsVoices: false,
        earlyMedia: true,
      },
    });

    this.instanceArn = this.instance.attrArn;
    this.instanceId = this.instance.attrId;

    // Create IAM role for Connect to invoke Lambda
    const connectLambdaRole = new iam.Role(this, 'ConnectLambdaRole', {
      assumedBy: new iam.ServicePrincipal('connect.amazonaws.com'),
      description: 'Role for Amazon Connect to invoke Lambda functions',
    });

    // Grant Connect permission to invoke the call handler Lambda
    props.callHandlerFunction.grantInvoke(connectLambdaRole);

    // Create Lambda function association with Connect instance
    const lambdaAssociation = new connect.CfnIntegrationAssociation(
      this,
      'CallHandlerAssociation',
      {
        instanceId: this.instanceId,
        integrationType: 'LAMBDA_FUNCTION',
        integrationArn: props.callHandlerFunction.functionArn,
      }
    );
    lambdaAssociation.node.addDependency(this.instance);

    // Create a basic queue for routing calls
    this.queue = new connect.CfnQueue(this, 'ServiceDeskQueue', {
      instanceArn: this.instanceArn,
      name: 'ServiceDeskQueue',
      description: 'Queue for service desk operator calls',
      hoursOfOperationArn: this.createHoursOfOperation(),
      maxContacts: 10,
      status: 'ENABLED',
    });
    this.queue.node.addDependency(this.instance);

    // Create routing profile for operators
    this.routingProfile = new connect.CfnRoutingProfile(this, 'OperatorRoutingProfile', {
      instanceArn: this.instanceArn,
      name: 'OperatorRoutingProfile',
      description: 'Routing profile for service desk operators',
      defaultOutboundQueueArn: this.queue.attrQueueArn,
      mediaConcurrencies: [
        {
          channel: 'VOICE',
          concurrency: 1,
        },
      ],
    });
    this.routingProfile.node.addDependency(this.queue);

    // Create contact flow that routes calls and triggers Lambda
    this.contactFlow = this.createContactFlow(props.callHandlerFunction);

    // Enable CloudWatch logging for contact flows
    if (props.contactFlowLogsEnabled) {
      this.enableContactFlowLogs();
    }

    // Outputs
    new cdk.CfnOutput(this, 'ConnectInstanceId', {
      value: this.instanceId,
      description: 'Amazon Connect Instance ID',
      exportName: `${cdk.Stack.of(this).stackName}-ConnectInstanceId`,
    });

    new cdk.CfnOutput(this, 'ConnectInstanceArn', {
      value: this.instanceArn,
      description: 'Amazon Connect Instance ARN',
      exportName: `${cdk.Stack.of(this).stackName}-ConnectInstanceArn`,
    });

    new cdk.CfnOutput(this, 'ContactFlowId', {
      value: this.contactFlow.attrContactFlowArn,
      description: 'Contact Flow ARN',
    });
  }

  /**
   * Create hours of operation (24/7 for service desk)
   */
  private createHoursOfOperation(): string {
    const hoursOfOperation = new connect.CfnHoursOfOperation(this, 'HoursOfOperation', {
      instanceArn: this.instanceArn,
      name: '24x7',
      description: '24 hours a day, 7 days a week',
      timeZone: 'UTC',
      config: [
        {
          day: 'MONDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'TUESDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'WEDNESDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'THURSDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'FRIDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'SATURDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
        {
          day: 'SUNDAY',
          startTime: { hours: 0, minutes: 0 },
          endTime: { hours: 23, minutes: 59 },
        },
      ],
    });
    hoursOfOperation.node.addDependency(this.instance);

    return hoursOfOperation.attrHoursOfOperationArn;
  }

  /**
   * Create contact flow with Lambda invocation and audio streaming
   */
  private createContactFlow(callHandlerFunction: lambda.IFunction): connect.CfnContactFlow {
    // Contact flow definition in JSON format
    // This flow:
    // 1. Invokes Lambda to initialize session
    // 2. Sets contact attributes with session metadata
    // 3. Starts media streaming for Transcribe with session metadata
    // 4. Routes call to operator queue
    const contactFlowContent = {
      Version: '2019-10-30',
      StartAction: 'InitializeCall',
      Actions: [
        {
          Identifier: 'InitializeCall',
          Type: 'InvokeExternalResource',
          Parameters: {
            FunctionArn: callHandlerFunction.functionArn,
            TimeLimit: '8',
          },
          Transitions: {
            NextAction: 'SetSessionAttributes',
            Errors: [
              {
                NextAction: 'SetSessionAttributes',
                ErrorType: 'NoMatchingError',
              },
            ],
            Conditions: [],
          },
        },
        {
          Identifier: 'SetSessionAttributes',
          Type: 'UpdateContactAttributes',
          Parameters: {
            Attributes: {
              sessionId: '$.External.sessionId',
              contactId: '$.External.contactId',
              customerPhoneNumber: '$.External.customerPhoneNumber',
              operatorId: '$.External.operatorId',
              transcribeSessionId: '$.External.transcribeSessionId',
            },
          },
          Transitions: {
            NextAction: 'StartMediaStreaming',
            Errors: [
              {
                NextAction: 'StartMediaStreaming',
                ErrorType: 'NoMatchingError',
              },
            ],
            Conditions: [],
          },
        },
        {
          Identifier: 'StartMediaStreaming',
          Type: 'StartMediaStreaming',
          Parameters: {
            TrackEvents: {
              CustomerAudio: true,
              AgentAudio: true,
            },
            MediaStreamTypes: ['AUDIO'],
            // Pass session metadata to Transcribe
            MediaStreamingConfiguration: {
              Enabled: true,
              ParticipantRole: 'CUSTOMER',
            },
          },
          Transitions: {
            NextAction: 'SetQueue',
            Errors: [
              {
                NextAction: 'SetQueue',
                ErrorType: 'NoMatchingError',
              },
            ],
            Conditions: [],
          },
        },
        {
          Identifier: 'SetQueue',
          Type: 'UpdateContactTargetQueue',
          Parameters: {
            QueueArn: this.queue.attrQueueArn,
          },
          Transitions: {
            NextAction: 'TransferToQueue',
            Errors: [
              {
                NextAction: 'Disconnect',
                ErrorType: 'NoMatchingError',
              },
            ],
            Conditions: [],
          },
        },
        {
          Identifier: 'TransferToQueue',
          Type: 'TransferContactToQueue',
          Parameters: {},
          Transitions: {
            NextAction: 'Disconnect',
            Errors: [
              {
                NextAction: 'Disconnect',
                ErrorType: 'QueueAtCapacity',
              },
              {
                NextAction: 'Disconnect',
                ErrorType: 'NoMatchingError',
              },
            ],
            Conditions: [],
          },
        },
        {
          Identifier: 'Disconnect',
          Type: 'DisconnectParticipant',
          Parameters: {},
          Transitions: {},
        },
      ],
    };

    const contactFlow = new connect.CfnContactFlow(this, 'ServiceDeskContactFlow', {
      instanceArn: this.instanceArn,
      name: 'ServiceDeskInboundFlow',
      description: 'Contact flow for service desk inbound calls with Lambda and media streaming',
      type: 'CONTACT_FLOW',
      content: JSON.stringify(contactFlowContent),
      state: 'ACTIVE',
    });
    contactFlow.node.addDependency(this.instance);
    contactFlow.node.addDependency(this.queue);

    return contactFlow;
  }

  /**
   * Enable CloudWatch logging for contact flows
   */
  private enableContactFlowLogs(): void {
    // Create log group for contact flow logs
    const logGroup = new logs.LogGroup(this, 'ContactFlowLogs', {
      logGroupName: `/aws/connect/${this.instance.instanceAlias}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Grant Connect permission to write logs
    logGroup.grantWrite(new iam.ServicePrincipal('connect.amazonaws.com'));
  }

  /**
   * Grant permissions to enable audio streaming to Kinesis Video Streams
   * This is required for Transcribe integration
   */
  public grantStreamingPermissions(role: iam.IRole): void {
    role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'kinesisvideo:DescribeStream',
          'kinesisvideo:GetDataEndpoint',
          'kinesisvideo:GetMedia',
        ],
        resources: ['*'],
      })
    );

    role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['connect:StartContactStreaming', 'connect:StopContactStreaming'],
        resources: [this.instanceArn + '/*'],
      })
    );
  }
}

