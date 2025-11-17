import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatch_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as sns_subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export interface MonitoringAlarmsProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * SNS topic for alarm notifications (optional, will create if not provided)
   */
  alarmTopic?: sns.ITopic;

  /**
   * Email addresses to receive alarm notifications
   */
  alarmEmails?: string[];

  /**
   * Lambda functions to monitor
   */
  lambdaFunctions: {
    callHandler?: lambda.IFunction;
    transcriptionHandler?: lambda.IFunction;
    sessionManager?: lambda.IFunction;
    eventRouter?: lambda.IFunction;
    insightsPublisher?: lambda.IFunction;
    supervisorAgent?: lambda.IFunction;
    serviceDeskAgent?: lambda.IFunction;
    knowledgebaseAgent?: lambda.IFunction;
  };

  /**
   * Transcribe service error threshold
   * Default: 5 errors in 5 minutes
   */
  transcribeErrorThreshold?: number;

  /**
   * AgentCore Runtime error threshold
   * Default: 5 errors in 5 minutes
   */
  agentCoreErrorThreshold?: number;

  /**
   * MCP server unavailability threshold (consecutive failures)
   * Default: 3 consecutive failures
   */
  mcpServerErrorThreshold?: number;

  /**
   * End-to-end latency threshold in milliseconds
   * Default: 5000ms (5 seconds)
   */
  latencyThreshold?: number;

  /**
   * Lambda error rate threshold (percentage)
   * Default: 5%
   */
  lambdaErrorRateThreshold?: number;
}

export class MonitoringAlarms extends Construct {
  public readonly alarmTopic: sns.ITopic;
  public readonly transcribeErrorAlarm: cloudwatch.Alarm;
  public readonly agentCoreRuntimeErrorAlarm: cloudwatch.Alarm;
  public readonly mcpServerUnavailableAlarm: cloudwatch.Alarm;
  public readonly highLatencyAlarm: cloudwatch.Alarm;
  public readonly lambdaErrorAlarms: Map<string, cloudwatch.Alarm>;
  public readonly compositeAlarm: cloudwatch.CompositeAlarm;

  constructor(scope: Construct, id: string, props: MonitoringAlarmsProps) {
    super(scope, id);

    const { environment, lambdaFunctions } = props;
    const transcribeErrorThreshold = props.transcribeErrorThreshold || 5;
    const agentCoreErrorThreshold = props.agentCoreErrorThreshold || 5;
    const mcpServerErrorThreshold = props.mcpServerErrorThreshold || 3;
    const latencyThreshold = props.latencyThreshold || 5000;
    const lambdaErrorRateThreshold = props.lambdaErrorRateThreshold || 5;

    // Create or use provided SNS topic
    this.alarmTopic = props.alarmTopic || new sns.Topic(this, 'AlarmTopic', {
      topicName: `${environment}-service-desk-alarms`,
      displayName: 'Service Desk System Alarms',
    });

    // Subscribe email addresses if provided
    if (props.alarmEmails && props.alarmEmails.length > 0) {
      props.alarmEmails.forEach((email, index) => {
        this.alarmTopic.addSubscription(
          new sns_subscriptions.EmailSubscription(email, {
            json: false,
          })
        );
      });
    }

    // Create alarm for Transcribe service errors
    this.transcribeErrorAlarm = this.createTranscribeErrorAlarm(
      environment,
      transcribeErrorThreshold
    );

    // Create alarm for AgentCore Runtime errors
    this.agentCoreRuntimeErrorAlarm = this.createAgentCoreRuntimeErrorAlarm(
      environment,
      agentCoreErrorThreshold
    );

    // Create alarm for MCP server unavailability
    this.mcpServerUnavailableAlarm = this.createMcpServerUnavailableAlarm(
      environment,
      mcpServerErrorThreshold
    );

    // Create alarm for high end-to-end latency
    this.highLatencyAlarm = this.createHighLatencyAlarm(environment, latencyThreshold);

    // Create alarms for Lambda function errors
    this.lambdaErrorAlarms = this.createLambdaErrorAlarms(
      environment,
      lambdaFunctions,
      lambdaErrorRateThreshold
    );

    // Create composite alarm for critical system health
    this.compositeAlarm = this.createCompositeAlarm(environment);

    // Stack outputs
    new cdk.CfnOutput(this, 'AlarmTopicArn', {
      value: this.alarmTopic.topicArn,
      description: 'SNS Topic ARN for alarm notifications',
      exportName: `${environment}-alarm-topic-arn`,
    });

    new cdk.CfnOutput(this, 'TranscribeErrorAlarmName', {
      value: this.transcribeErrorAlarm.alarmName,
      description: 'Transcribe service error alarm name',
    });

    new cdk.CfnOutput(this, 'AgentCoreRuntimeErrorAlarmName', {
      value: this.agentCoreRuntimeErrorAlarm.alarmName,
      description: 'AgentCore Runtime error alarm name',
    });

    new cdk.CfnOutput(this, 'McpServerUnavailableAlarmName', {
      value: this.mcpServerUnavailableAlarm.alarmName,
      description: 'MCP server unavailability alarm name',
    });

    new cdk.CfnOutput(this, 'HighLatencyAlarmName', {
      value: this.highLatencyAlarm.alarmName,
      description: 'High latency alarm name',
    });

    new cdk.CfnOutput(this, 'CompositeAlarmName', {
      value: this.compositeAlarm.alarmName,
      description: 'Composite system health alarm name',
    });

    // Add tags
    cdk.Tags.of(this).add('Component', 'MonitoringAlarms');
    cdk.Tags.of(this).add('Environment', environment);
  }

  /**
   * Create alarm for Transcribe service errors
   */
  private createTranscribeErrorAlarm(
    environment: string,
    threshold: number
  ): cloudwatch.Alarm {
    const metric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'TranscriptionErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    });

    const alarm = new cloudwatch.Alarm(this, 'TranscribeErrorAlarm', {
      alarmName: `${environment}-transcribe-service-errors`,
      alarmDescription: `Transcribe service experiencing errors (threshold: ${threshold} errors in 5 minutes)`,
      metric,
      threshold,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    alarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    alarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

    return alarm;
  }

  /**
   * Create alarm for AgentCore Runtime errors
   */
  private createAgentCoreRuntimeErrorAlarm(
    environment: string,
    threshold: number
  ): cloudwatch.Alarm {
    const metric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Agents',
      metricName: 'AgentErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    });

    const alarm = new cloudwatch.Alarm(this, 'AgentCoreRuntimeErrorAlarm', {
      alarmName: `${environment}-agentcore-runtime-errors`,
      alarmDescription: `AgentCore Runtime experiencing errors (threshold: ${threshold} errors in 5 minutes)`,
      metric,
      threshold,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    alarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    alarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

    return alarm;
  }

  /**
   * Create alarm for MCP server unavailability
   */
  private createMcpServerUnavailableAlarm(
    environment: string,
    threshold: number
  ): cloudwatch.Alarm {
    const metric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/MCP',
      metricName: 'MCPServerErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(1),
    });

    const alarm = new cloudwatch.Alarm(this, 'McpServerUnavailableAlarm', {
      alarmName: `${environment}-mcp-server-unavailable`,
      alarmDescription: `MCP server unavailable (threshold: ${threshold} consecutive failures)`,
      metric,
      threshold,
      evaluationPeriods: threshold,
      datapointsToAlarm: threshold,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.BREACHING,
    });

    alarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    alarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

    return alarm;
  }

  /**
   * Create alarm for high end-to-end latency
   */
  private createHighLatencyAlarm(environment: string, threshold: number): cloudwatch.Alarm {
    const metric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'EndToEndLatency',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(5),
    });

    const alarm = new cloudwatch.Alarm(this, 'HighLatencyAlarm', {
      alarmName: `${environment}-high-end-to-end-latency`,
      alarmDescription: `End-to-end latency exceeds ${threshold}ms`,
      metric,
      threshold,
      evaluationPeriods: 3,
      datapointsToAlarm: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    alarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    alarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

    return alarm;
  }

  /**
   * Create alarms for Lambda function errors
   */
  private createLambdaErrorAlarms(
    environment: string,
    lambdaFunctions: MonitoringAlarmsProps['lambdaFunctions'],
    errorRateThreshold: number
  ): Map<string, cloudwatch.Alarm> {
    const alarms = new Map<string, cloudwatch.Alarm>();

    const functions = [
      { name: 'CallHandler', key: 'callHandler', func: lambdaFunctions.callHandler },
      { name: 'TranscriptionHandler', key: 'transcriptionHandler', func: lambdaFunctions.transcriptionHandler },
      { name: 'SessionManager', key: 'sessionManager', func: lambdaFunctions.sessionManager },
      { name: 'EventRouter', key: 'eventRouter', func: lambdaFunctions.eventRouter },
      { name: 'InsightsPublisher', key: 'insightsPublisher', func: lambdaFunctions.insightsPublisher },
      { name: 'SupervisorAgent', key: 'supervisorAgent', func: lambdaFunctions.supervisorAgent },
      { name: 'ServiceDeskAgent', key: 'serviceDeskAgent', func: lambdaFunctions.serviceDeskAgent },
      { name: 'KnowledgebaseAgent', key: 'knowledgebaseAgent', func: lambdaFunctions.knowledgebaseAgent },
    ];

    functions.forEach(({ name, key, func }) => {
      if (func) {
        // Error rate alarm (percentage)
        const errorRateMetric = new cloudwatch.MathExpression({
          expression: '(errors / invocations) * 100',
          usingMetrics: {
            errors: func.metricErrors({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
            }),
            invocations: func.metricInvocations({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
            }),
          },
          label: `${name} Error Rate %`,
        });

        const errorRateAlarm = new cloudwatch.Alarm(this, `${name}ErrorRateAlarm`, {
          alarmName: `${environment}-${key}-error-rate`,
          alarmDescription: `${name} Lambda error rate exceeds ${errorRateThreshold}%`,
          metric: errorRateMetric,
          threshold: errorRateThreshold,
          evaluationPeriods: 2,
          datapointsToAlarm: 2,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        });

        errorRateAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
        alarms.set(`${key}-error-rate`, errorRateAlarm);

        // Throttle alarm
        const throttleAlarm = new cloudwatch.Alarm(this, `${name}ThrottleAlarm`, {
          alarmName: `${environment}-${key}-throttles`,
          alarmDescription: `${name} Lambda experiencing throttles`,
          metric: func.metricThrottles({
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
          threshold: 5,
          evaluationPeriods: 2,
          datapointsToAlarm: 2,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        });

        throttleAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
        alarms.set(`${key}-throttles`, throttleAlarm);
      }
    });

    return alarms;
  }

  /**
   * Create composite alarm for critical system health
   */
  private createCompositeAlarm(environment: string): cloudwatch.CompositeAlarm {
    const alarmRule = cloudwatch.AlarmRule.anyOf(
      cloudwatch.AlarmRule.fromAlarm(this.transcribeErrorAlarm, cloudwatch.AlarmState.ALARM),
      cloudwatch.AlarmRule.fromAlarm(this.agentCoreRuntimeErrorAlarm, cloudwatch.AlarmState.ALARM),
      cloudwatch.AlarmRule.fromAlarm(this.mcpServerUnavailableAlarm, cloudwatch.AlarmState.ALARM),
      cloudwatch.AlarmRule.fromAlarm(this.highLatencyAlarm, cloudwatch.AlarmState.ALARM)
    );

    const compositeAlarm = new cloudwatch.CompositeAlarm(this, 'SystemHealthCompositeAlarm', {
      alarmName: `${environment}-system-health-critical`,
      alarmDescription: 'Critical system health issue detected - one or more critical alarms triggered',
      compositeAlarmName: `${environment}-system-health-critical`,
      alarmRule,
    });

    compositeAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    compositeAlarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

    return compositeAlarm;
  }

  /**
   * Add custom alarm
   */
  public addCustomAlarm(id: string, alarm: cloudwatch.Alarm): void {
    alarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    alarm.addOkAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
  }
}
