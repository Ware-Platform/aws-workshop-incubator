import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as cloudwatch_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface AgentCoreObservabilityProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Enable X-Ray tracing for agent invocations
   * Default: true
   */
  enableXRayTracing?: boolean;

  /**
   * Enable CloudWatch alarms
   * Default: true
   */
  enableAlarms?: boolean;

  /**
   * SNS topic for alarm notifications (optional)
   */
  alarmTopic?: sns.ITopic;

  /**
   * Error rate threshold for alarms (percentage)
   * Default: 5
   */
  errorRateThreshold?: number;

  /**
   * Latency threshold for alarms (milliseconds)
   * Default: 5000
   */
  latencyThreshold?: number;
}

export class AgentCoreObservability extends Construct {
  public readonly dashboard: cloudwatch.Dashboard;
  public readonly alarmTopic?: sns.ITopic;
  public readonly observabilityRole: iam.Role;
  public readonly agentLogGroup: logs.LogGroup;

  constructor(scope: Construct, id: string, props: AgentCoreObservabilityProps) {
    super(scope, id);

    const { environment } = props;
    const enableXRayTracing = props.enableXRayTracing !== false;
    const enableAlarms = props.enableAlarms !== false;
    const errorRateThreshold = props.errorRateThreshold || 5;
    const latencyThreshold = props.latencyThreshold || 5000;

    // Create IAM role for observability access
    this.observabilityRole = new iam.Role(this, 'ObservabilityRole', {
      roleName: `${environment}-agentcore-observability`,
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('bedrock.amazonaws.com'),
        new iam.ServicePrincipal('lambda.amazonaws.com'),
        new iam.ServicePrincipal('xray.amazonaws.com')
      ),
      description: 'Role for AgentCore observability and monitoring',
    });

    // Grant X-Ray permissions if enabled
    if (enableXRayTracing) {
      this.observabilityRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'xray:PutTraceSegments',
            'xray:PutTelemetryRecords',
            'xray:GetSamplingRules',
            'xray:GetSamplingTargets',
            'xray:GetSamplingStatisticSummaries',
          ],
          resources: ['*'],
        })
      );
    }

    // Create CloudWatch Log Group for agent operations
    this.agentLogGroup = new logs.LogGroup(this, 'AgentLogGroup', {
      logGroupName: `/aws/bedrock/agentcore/agents/${environment}`,
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Grant CloudWatch permissions
    this.observabilityRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'cloudwatch:PutMetricData',
          'cloudwatch:GetMetricData',
          'cloudwatch:GetMetricStatistics',
          'cloudwatch:ListMetrics',
        ],
        resources: ['*'],
      })
    );

    // Create SNS topic for alarms if not provided
    if (enableAlarms) {
      this.alarmTopic = props.alarmTopic || new sns.Topic(this, 'AlarmTopic', {
        topicName: `${environment}-agentcore-alarms`,
        displayName: 'AgentCore Alarms',
      });

      new cdk.CfnOutput(this, 'AlarmTopicArn', {
        value: this.alarmTopic.topicArn,
        description: 'SNS Topic ARN for AgentCore alarms',
        exportName: `${environment}-agentcore-alarm-topic-arn`,
      });
    }

    // Create CloudWatch Dashboard
    this.dashboard = new cloudwatch.Dashboard(this, 'AgentCoreDashboard', {
      dashboardName: `${environment}-agentcore-metrics`,
    });

    // Add agent invocation metrics
    const agentInvocationsMetric = new cloudwatch.Metric({
      namespace: 'AWS/Bedrock',
      metricName: 'AgentInvocations',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    });

    const agentErrorsMetric = new cloudwatch.Metric({
      namespace: 'AWS/Bedrock',
      metricName: 'AgentErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    });

    const agentLatencyMetric = new cloudwatch.Metric({
      namespace: 'AWS/Bedrock',
      metricName: 'AgentLatency',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(5),
    });

    const tokenUsageMetric = new cloudwatch.Metric({
      namespace: 'AWS/Bedrock',
      metricName: 'TokenUsage',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    });

    // Add widgets to dashboard
    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Agent Invocations',
        left: [agentInvocationsMetric],
        width: 12,
        height: 6,
      }),
      new cloudwatch.GraphWidget({
        title: 'Agent Errors',
        left: [agentErrorsMetric],
        width: 12,
        height: 6,
      })
    );

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Agent Latency (ms)',
        left: [agentLatencyMetric],
        width: 12,
        height: 6,
      }),
      new cloudwatch.GraphWidget({
        title: 'Token Usage',
        left: [tokenUsageMetric],
        width: 12,
        height: 6,
      })
    );

    // Create alarms if enabled
    if (enableAlarms && this.alarmTopic) {
      // Alarm for high error rate
      const errorRateAlarm = new cloudwatch.Alarm(this, 'AgentErrorRateAlarm', {
        alarmName: `${environment}-agentcore-high-error-rate`,
        alarmDescription: `Agent error rate exceeds ${errorRateThreshold}%`,
        metric: agentErrorsMetric,
        threshold: errorRateThreshold,
        evaluationPeriods: 2,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      errorRateAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

      // Alarm for high latency
      const latencyAlarm = new cloudwatch.Alarm(this, 'AgentLatencyAlarm', {
        alarmName: `${environment}-agentcore-high-latency`,
        alarmDescription: `Agent latency exceeds ${latencyThreshold}ms`,
        metric: agentLatencyMetric,
        threshold: latencyThreshold,
        evaluationPeriods: 3,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      latencyAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));

      // Alarm for AgentCore Runtime errors
      const runtimeErrorAlarm = new cloudwatch.Alarm(this, 'RuntimeErrorAlarm', {
        alarmName: `${environment}-agentcore-runtime-errors`,
        alarmDescription: 'AgentCore Runtime experiencing errors',
        metric: new cloudwatch.Metric({
          namespace: 'AWS/Bedrock',
          metricName: 'RuntimeErrors',
          dimensionsMap: {
            Environment: environment,
          },
          statistic: 'Sum',
          period: cdk.Duration.minutes(5),
        }),
        threshold: 5,
        evaluationPeriods: 2,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      runtimeErrorAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(this.alarmTopic));
    }

    // Stack outputs
    new cdk.CfnOutput(this, 'DashboardUrl', {
      value: `https://console.aws.amazon.com/cloudwatch/home?region=${cdk.Stack.of(this).region}#dashboards:name=${this.dashboard.dashboardName}`,
      description: 'CloudWatch Dashboard URL',
    });

    new cdk.CfnOutput(this, 'AgentLogGroupName', {
      value: this.agentLogGroup.logGroupName,
      description: 'CloudWatch Log Group for agent operations',
      exportName: `${environment}-agentcore-log-group`,
    });

    new cdk.CfnOutput(this, 'ObservabilityRoleArn', {
      value: this.observabilityRole.roleArn,
      description: 'IAM Role ARN for observability access',
      exportName: `${environment}-agentcore-observability-role-arn`,
    });

    new cdk.CfnOutput(this, 'XRayTracingEnabled', {
      value: enableXRayTracing.toString(),
      description: 'X-Ray tracing status',
    });

    // Add tags
    cdk.Tags.of(this).add('Component', 'AgentCoreObservability');
    cdk.Tags.of(this).add('Environment', environment);
    cdk.Tags.of(this).add('ManagedBy', 'CDK');
  }

  /**
   * Grant a principal access to write metrics and logs
   */
  public grantMetricsAccess(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: [
        'cloudwatch:PutMetricData',
        'logs:CreateLogStream',
        'logs:PutLogEvents',
      ],
      resourceArns: [
        '*',
        this.agentLogGroup.logGroupArn,
      ],
    });
  }

  /**
   * Add a custom metric widget to the dashboard
   */
  public addCustomWidget(widget: cloudwatch.IWidget): void {
    this.dashboard.addWidgets(widget);
  }
}
