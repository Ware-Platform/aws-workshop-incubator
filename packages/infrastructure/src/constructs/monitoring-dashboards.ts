import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';

export interface MonitoringDashboardsProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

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
    dataCleanup?: lambda.IFunction;
  };

  /**
   * DynamoDB tables to monitor
   */
  dynamoTables?: {
    connections?: dynamodb.ITable;
  };

  /**
   * Amazon Connect instance ID (optional)
   */
  connectInstanceId?: string;

  /**
   * AgentCore Memory Store ID (optional)
   */
  agentCoreMemoryId?: string;

  /**
   * AgentCore Gateway ID (optional)
   */
  agentCoreGatewayId?: string;
}

export class MonitoringDashboards extends Construct {
  public readonly callMetricsDashboard: cloudwatch.Dashboard;
  public readonly transcriptionMetricsDashboard: cloudwatch.Dashboard;
  public readonly agentMetricsDashboard: cloudwatch.Dashboard;
  public readonly costTrackingDashboard: cloudwatch.Dashboard;
  public readonly systemHealthDashboard: cloudwatch.Dashboard;

  constructor(scope: Construct, id: string, props: MonitoringDashboardsProps) {
    super(scope, id);

    const { environment, lambdaFunctions } = props;

    // Create Call Metrics Dashboard
    this.callMetricsDashboard = this.createCallMetricsDashboard(environment, props);

    // Create Transcription Metrics Dashboard
    this.transcriptionMetricsDashboard = this.createTranscriptionMetricsDashboard(environment, props);

    // Create Agent Metrics Dashboard
    this.agentMetricsDashboard = this.createAgentMetricsDashboard(environment, props);

    // Create Cost Tracking Dashboard
    this.costTrackingDashboard = this.createCostTrackingDashboard(environment, props);

    // Create System Health Dashboard (overview)
    this.systemHealthDashboard = this.createSystemHealthDashboard(environment, props);

    // Stack outputs
    new cdk.CfnOutput(this, 'CallMetricsDashboardUrl', {
      value: this.getDashboardUrl(this.callMetricsDashboard),
      description: 'CloudWatch Dashboard URL for call metrics',
    });

    new cdk.CfnOutput(this, 'TranscriptionMetricsDashboardUrl', {
      value: this.getDashboardUrl(this.transcriptionMetricsDashboard),
      description: 'CloudWatch Dashboard URL for transcription metrics',
    });

    new cdk.CfnOutput(this, 'AgentMetricsDashboardUrl', {
      value: this.getDashboardUrl(this.agentMetricsDashboard),
      description: 'CloudWatch Dashboard URL for agent metrics',
    });

    new cdk.CfnOutput(this, 'CostTrackingDashboardUrl', {
      value: this.getDashboardUrl(this.costTrackingDashboard),
      description: 'CloudWatch Dashboard URL for cost tracking',
    });

    new cdk.CfnOutput(this, 'SystemHealthDashboardUrl', {
      value: this.getDashboardUrl(this.systemHealthDashboard),
      description: 'CloudWatch Dashboard URL for system health overview',
    });

    // Add tags
    cdk.Tags.of(this).add('Component', 'MonitoringDashboards');
    cdk.Tags.of(this).add('Environment', environment);
  }

  /**
   * Create dashboard for call metrics
   */
  private createCallMetricsDashboard(
    environment: string,
    props: MonitoringDashboardsProps
  ): cloudwatch.Dashboard {
    const dashboard = new cloudwatch.Dashboard(this, 'CallMetricsDashboard', {
      dashboardName: `${environment}-call-metrics`,
    });

    // Total calls metric
    const totalCallsMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'TotalCalls',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Total Calls',
    });

    // Active calls metric
    const activeCallsMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'ActiveCalls',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(1),
      label: 'Concurrent Active Calls',
    });

    // Call duration metric
    const callDurationMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'CallDuration',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(5),
      label: 'Average Call Duration (seconds)',
    });

    // Session creation metric
    const sessionCreationMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'SessionCreated',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Sessions Created',
    });

    // Add widgets
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Total Calls Over Time',
        left: [totalCallsMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      }),
      new cloudwatch.GraphWidget({
        title: 'Concurrent Active Calls',
        left: [activeCallsMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Average Call Duration',
        left: [callDurationMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Seconds',
          showUnits: false,
        },
      }),
      new cloudwatch.GraphWidget({
        title: 'Sessions Created',
        left: [sessionCreationMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      })
    );

    // Add Lambda metrics for call handler
    if (props.lambdaFunctions.callHandler) {
      dashboard.addWidgets(
        new cloudwatch.GraphWidget({
          title: 'Call Handler Lambda - Invocations & Errors',
          left: [
            props.lambdaFunctions.callHandler.metricInvocations({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
              label: 'Invocations',
            }),
          ],
          right: [
            props.lambdaFunctions.callHandler.metricErrors({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
              label: 'Errors',
            }),
          ],
          width: 12,
          height: 6,
        }),
        new cloudwatch.GraphWidget({
          title: 'Call Handler Lambda - Duration',
          left: [
            props.lambdaFunctions.callHandler.metricDuration({
              statistic: 'Average',
              period: cdk.Duration.minutes(5),
              label: 'Avg Duration',
            }),
            props.lambdaFunctions.callHandler.metricDuration({
              statistic: 'Maximum',
              period: cdk.Duration.minutes(5),
              label: 'Max Duration',
            }),
          ],
          width: 12,
          height: 6,
          leftYAxis: {
            label: 'Milliseconds',
            showUnits: false,
          },
        })
      );
    }

    return dashboard;
  }

  /**
   * Create dashboard for transcription metrics
   */
  private createTranscriptionMetricsDashboard(
    environment: string,
    props: MonitoringDashboardsProps
  ): cloudwatch.Dashboard {
    const dashboard = new cloudwatch.Dashboard(this, 'TranscriptionMetricsDashboard', {
      dashboardName: `${environment}-transcription-metrics`,
    });

    // Transcription events metric
    const transcriptionEventsMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'TranscriptionEvents',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Transcription Events',
    });

    // Transcription latency metric
    const transcriptionLatencyMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'TranscriptionLatency',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(5),
      label: 'Average Latency (ms)',
    });

    // Transcription error rate metric
    const transcriptionErrorRateMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk',
      metricName: 'TranscriptionErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Transcription Errors',
    });

    // Add widgets
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Transcription Events Over Time',
        left: [transcriptionEventsMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      }),
      new cloudwatch.GraphWidget({
        title: 'Transcription Latency',
        left: [
          transcriptionLatencyMetric,
          new cloudwatch.Metric({
            namespace: 'ServiceDesk',
            metricName: 'TranscriptionLatency',
            dimensionsMap: {
              Environment: environment,
            },
            statistic: 'Maximum',
            period: cdk.Duration.minutes(5),
            label: 'Max Latency (ms)',
          }),
        ],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Milliseconds',
          showUnits: false,
        },
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Transcription Error Rate',
        left: [transcriptionErrorRateMetric],
        width: 24,
        height: 6,
        leftYAxis: {
          label: 'Errors',
          showUnits: false,
        },
      })
    );

    // Add Lambda metrics for transcription handler
    if (props.lambdaFunctions.transcriptionHandler) {
      dashboard.addWidgets(
        new cloudwatch.GraphWidget({
          title: 'Transcription Handler Lambda - Invocations & Errors',
          left: [
            props.lambdaFunctions.transcriptionHandler.metricInvocations({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
              label: 'Invocations',
            }),
          ],
          right: [
            props.lambdaFunctions.transcriptionHandler.metricErrors({
              statistic: 'Sum',
              period: cdk.Duration.minutes(5),
              label: 'Errors',
            }),
          ],
          width: 12,
          height: 6,
        }),
        new cloudwatch.GraphWidget({
          title: 'Transcription Handler Lambda - Duration',
          left: [
            props.lambdaFunctions.transcriptionHandler.metricDuration({
              statistic: 'Average',
              period: cdk.Duration.minutes(5),
              label: 'Avg Duration',
            }),
            props.lambdaFunctions.transcriptionHandler.metricDuration({
              statistic: 'p99',
              period: cdk.Duration.minutes(5),
              label: 'P99 Duration',
            }),
          ],
          width: 12,
          height: 6,
          leftYAxis: {
            label: 'Milliseconds',
            showUnits: false,
          },
        })
      );
    }

    return dashboard;
  }

  /**
   * Create dashboard for agent metrics
   */
  private createAgentMetricsDashboard(
    environment: string,
    props: MonitoringDashboardsProps
  ): cloudwatch.Dashboard {
    const dashboard = new cloudwatch.Dashboard(this, 'AgentMetricsDashboard', {
      dashboardName: `${environment}-agent-metrics`,
    });

    // Agent invocations metric
    const agentInvocationsMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Agents',
      metricName: 'AgentInvocations',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Total Agent Invocations',
    });

    // Agent success rate metric
    const agentSuccessMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Agents',
      metricName: 'AgentSuccess',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Successful Invocations',
    });

    const agentErrorMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Agents',
      metricName: 'AgentErrors',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
      label: 'Failed Invocations',
    });

    // Agent response time metric
    const agentResponseTimeMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Agents',
      metricName: 'AgentResponseTime',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Average',
      period: cdk.Duration.minutes(5),
      label: 'Average Response Time (ms)',
    });

    // Add widgets
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Agent Invocations',
        left: [agentInvocationsMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      }),
      new cloudwatch.GraphWidget({
        title: 'Agent Success vs Errors',
        left: [agentSuccessMetric, agentErrorMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Agent Response Time',
        left: [
          agentResponseTimeMetric,
          new cloudwatch.Metric({
            namespace: 'ServiceDesk/Agents',
            metricName: 'AgentResponseTime',
            dimensionsMap: {
              Environment: environment,
            },
            statistic: 'p99',
            period: cdk.Duration.minutes(5),
            label: 'P99 Response Time (ms)',
          }),
        ],
        width: 24,
        height: 6,
        leftYAxis: {
          label: 'Milliseconds',
          showUnits: false,
        },
      })
    );

    // Add per-agent metrics
    const agentFunctions = [
      { name: 'Supervisor Agent', func: props.lambdaFunctions.supervisorAgent },
      { name: 'Service Desk Agent', func: props.lambdaFunctions.serviceDeskAgent },
      { name: 'Knowledgebase Agent', func: props.lambdaFunctions.knowledgebaseAgent },
    ];

    agentFunctions.forEach(({ name, func }) => {
      if (func) {
        dashboard.addWidgets(
          new cloudwatch.GraphWidget({
            title: `${name} - Invocations & Errors`,
            left: [
              func.metricInvocations({
                statistic: 'Sum',
                period: cdk.Duration.minutes(5),
                label: 'Invocations',
              }),
            ],
            right: [
              func.metricErrors({
                statistic: 'Sum',
                period: cdk.Duration.minutes(5),
                label: 'Errors',
              }),
            ],
            width: 12,
            height: 6,
          })
        );
      }
    });

    return dashboard;
  }

  /**
   * Create dashboard for cost tracking
   */
  private createCostTrackingDashboard(
    environment: string,
    props: MonitoringDashboardsProps
  ): cloudwatch.Dashboard {
    const dashboard = new cloudwatch.Dashboard(this, 'CostTrackingDashboard', {
      dashboardName: `${environment}-cost-tracking`,
    });

    // Token usage metric
    const tokenUsageMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Costs',
      metricName: 'TokenUsage',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.hours(1),
      label: 'Total Tokens Used',
    });

    // API calls metric
    const apiCallsMetric = new cloudwatch.Metric({
      namespace: 'ServiceDesk/Costs',
      metricName: 'APICallsCount',
      dimensionsMap: {
        Environment: environment,
      },
      statistic: 'Sum',
      period: cdk.Duration.hours(1),
      label: 'Total API Calls',
    });

    // Lambda invocations cost estimate
    const lambdaInvocationsMetric = new cloudwatch.MathExpression({
      expression: 'SUM(METRICS())',
      usingMetrics: {
        ...(props.lambdaFunctions.callHandler && {
          m1: props.lambdaFunctions.callHandler.metricInvocations({
            statistic: 'Sum',
            period: cdk.Duration.hours(1),
          }),
        }),
        ...(props.lambdaFunctions.transcriptionHandler && {
          m2: props.lambdaFunctions.transcriptionHandler.metricInvocations({
            statistic: 'Sum',
            period: cdk.Duration.hours(1),
          }),
        }),
        ...(props.lambdaFunctions.sessionManager && {
          m3: props.lambdaFunctions.sessionManager.metricInvocations({
            statistic: 'Sum',
            period: cdk.Duration.hours(1),
          }),
        }),
        ...(props.lambdaFunctions.eventRouter && {
          m4: props.lambdaFunctions.eventRouter.metricInvocations({
            statistic: 'Sum',
            period: cdk.Duration.hours(1),
          }),
        }),
        ...(props.lambdaFunctions.insightsPublisher && {
          m5: props.lambdaFunctions.insightsPublisher.metricInvocations({
            statistic: 'Sum',
            period: cdk.Duration.hours(1),
          }),
        }),
      },
      label: 'Total Lambda Invocations',
      period: cdk.Duration.hours(1),
    });

    // Add widgets
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Token Usage Over Time',
        left: [tokenUsageMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Tokens',
          showUnits: false,
        },
      }),
      new cloudwatch.GraphWidget({
        title: 'API Calls Over Time',
        left: [apiCallsMetric],
        width: 12,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda Invocations (All Functions)',
        left: [lambdaInvocationsMetric],
        width: 24,
        height: 6,
        leftYAxis: {
          label: 'Count',
          showUnits: false,
        },
      })
    );

    // Add single value widgets for daily totals
    dashboard.addWidgets(
      new cloudwatch.SingleValueWidget({
        title: 'Tokens Used (Last 24h)',
        metrics: [
          new cloudwatch.Metric({
            namespace: 'ServiceDesk/Costs',
            metricName: 'TokenUsage',
            dimensionsMap: {
              Environment: environment,
            },
            statistic: 'Sum',
            period: cdk.Duration.hours(24),
          }),
        ],
        width: 8,
        height: 6,
      }),
      new cloudwatch.SingleValueWidget({
        title: 'API Calls (Last 24h)',
        metrics: [
          new cloudwatch.Metric({
            namespace: 'ServiceDesk/Costs',
            metricName: 'APICallsCount',
            dimensionsMap: {
              Environment: environment,
            },
            statistic: 'Sum',
            period: cdk.Duration.hours(24),
          }),
        ],
        width: 8,
        height: 6,
      }),
      new cloudwatch.SingleValueWidget({
        title: 'Lambda Invocations (Last 24h)',
        metrics: [lambdaInvocationsMetric],
        setPeriodToTimeRange: false,
        width: 8,
        height: 6,
      })
    );

    return dashboard;
  }

  /**
   * Create system health overview dashboard
   */
  private createSystemHealthDashboard(
    environment: string,
    props: MonitoringDashboardsProps
  ): cloudwatch.Dashboard {
    const dashboard = new cloudwatch.Dashboard(this, 'SystemHealthDashboard', {
      dashboardName: `${environment}-system-health`,
    });

    // Overall system health metrics
    const systemErrorsMetric = new cloudwatch.MathExpression({
      expression: 'SUM(METRICS())',
      usingMetrics: {
        ...(props.lambdaFunctions.callHandler && {
          m1: props.lambdaFunctions.callHandler.metricErrors({
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        }),
        ...(props.lambdaFunctions.transcriptionHandler && {
          m2: props.lambdaFunctions.transcriptionHandler.metricErrors({
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        }),
        ...(props.lambdaFunctions.eventRouter && {
          m3: props.lambdaFunctions.eventRouter.metricErrors({
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        }),
        ...(props.lambdaFunctions.supervisorAgent && {
          m4: props.lambdaFunctions.supervisorAgent.metricErrors({
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        }),
      },
      label: 'Total System Errors',
      period: cdk.Duration.minutes(5),
    });

    // Add widgets
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'System-Wide Errors',
        left: [systemErrorsMetric],
        width: 24,
        height: 6,
        leftYAxis: {
          label: 'Errors',
          showUnits: false,
        },
      })
    );

    // Add individual component health
    const components = [
      { name: 'Call Handler', func: props.lambdaFunctions.callHandler },
      { name: 'Transcription Handler', func: props.lambdaFunctions.transcriptionHandler },
      { name: 'Session Manager', func: props.lambdaFunctions.sessionManager },
      { name: 'Event Router', func: props.lambdaFunctions.eventRouter },
      { name: 'Insights Publisher', func: props.lambdaFunctions.insightsPublisher },
      { name: 'Supervisor Agent', func: props.lambdaFunctions.supervisorAgent },
      { name: 'Service Desk Agent', func: props.lambdaFunctions.serviceDeskAgent },
    ];

    components.forEach(({ name, func }) => {
      if (func) {
        dashboard.addWidgets(
          new cloudwatch.SingleValueWidget({
            title: `${name} - Error Rate`,
            metrics: [
              new cloudwatch.MathExpression({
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
                label: 'Error Rate %',
              }),
            ],
            width: 6,
            height: 4,
          })
        );
      }
    });

    return dashboard;
  }

  /**
   * Get CloudWatch console URL for a dashboard
   */
  private getDashboardUrl(dashboard: cloudwatch.Dashboard): string {
    const region = cdk.Stack.of(this).region;
    return `https://console.aws.amazon.com/cloudwatch/home?region=${region}#dashboards:name=${dashboard.dashboardName}`;
  }
}
