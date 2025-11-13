import * as cdk from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface AgentCoreMemoryProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Short-term memory retention in days (session duration)
   * Default: 1 day
   */
  shortTermRetentionDays?: number;

  /**
   * Long-term memory retention in days
   * Default: 90 days
   */
  longTermRetentionDays?: number;

  /**
   * Enable encryption with AWS KMS
   * Default: true
   */
  enableEncryption?: boolean;

  /**
   * Custom KMS key for encryption (optional)
   * If not provided, a new key will be created
   */
  encryptionKey?: kms.IKey;
}

export class AgentCoreMemory extends Construct {
  public readonly memoryStoreId: string;
  public readonly encryptionKey: kms.IKey;
  public readonly memoryAccessRole: iam.Role;
  public readonly shortTermRetentionDays: number;
  public readonly longTermRetentionDays: number;

  constructor(scope: Construct, id: string, props: AgentCoreMemoryProps) {
    super(scope, id);

    const { environment } = props;
    this.shortTermRetentionDays = props.shortTermRetentionDays || 1;
    this.longTermRetentionDays = props.longTermRetentionDays || 90;
    const enableEncryption = props.enableEncryption !== false;

    // Create or use existing KMS key for memory encryption
    if (enableEncryption) {
      this.encryptionKey = props.encryptionKey || new kms.Key(this, 'MemoryEncryptionKey', {
        description: `AgentCore Memory encryption key for ${environment}`,
        enableKeyRotation: true,
        removalPolicy: cdk.RemovalPolicy.RETAIN,
        alias: `agentcore-memory-${environment}`,
      });

      // Add key policy for AgentCore service
      this.encryptionKey.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: 'AllowAgentCoreService',
          effect: iam.Effect.ALLOW,
          principals: [new iam.ServicePrincipal('bedrock.amazonaws.com')],
          actions: [
            'kms:Decrypt',
            'kms:Encrypt',
            'kms:GenerateDataKey',
            'kms:DescribeKey',
          ],
          resources: ['*'],
          conditions: {
            StringEquals: {
              'kms:ViaService': `bedrock.${cdk.Stack.of(this).region}.amazonaws.com`,
            },
          },
        })
      );
    } else {
      // Create a placeholder key reference (not used if encryption is disabled)
      this.encryptionKey = kms.Key.fromKeyArn(
        this,
        'PlaceholderKey',
        `arn:aws:kms:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:key/placeholder`
      );
    }

    // Create IAM role for agents to access AgentCore Memory
    this.memoryAccessRole = new iam.Role(this, 'MemoryAccessRole', {
      roleName: `${environment}-agentcore-memory-access`,
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('bedrock.amazonaws.com'),
        new iam.ServicePrincipal('lambda.amazonaws.com')
      ),
      description: 'Role for agents to access AgentCore Memory',
    });

    // Grant permissions to access AgentCore Memory
    this.memoryAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:InvokeAgent',
          'bedrock:Retrieve',
          'bedrock:RetrieveAndGenerate',
          'bedrock:GetAgentMemory',
          'bedrock:PutAgentMemory',
          'bedrock:DeleteAgentMemory',
          'bedrock:ListAgentMemories',
        ],
        resources: [
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent/*`,
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-memory/*`,
        ],
      })
    );

    // Grant KMS permissions if encryption is enabled
    if (enableEncryption && this.encryptionKey) {
      this.encryptionKey.grantEncryptDecrypt(this.memoryAccessRole);
    }

    // Add CloudWatch Logs permissions for memory operations
    this.memoryAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'logs:CreateLogGroup',
          'logs:CreateLogStream',
          'logs:PutLogEvents',
        ],
        resources: [
          `arn:aws:logs:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:log-group:/aws/bedrock/agentcore/memory/*`,
        ],
      })
    );

    // Create CloudWatch Log Group for memory operations
    const memoryLogGroup = new logs.LogGroup(this, 'MemoryLogGroup', {
      logGroupName: `/aws/bedrock/agentcore/memory/${environment}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Generate a unique memory store identifier
    // Note: In a real implementation, this would be created via Bedrock API
    // For now, we use a logical identifier that will be used in agent configurations
    this.memoryStoreId = `${environment}-service-desk-memory`;

    // Stack outputs
    new cdk.CfnOutput(this, 'MemoryStoreId', {
      value: this.memoryStoreId,
      description: 'AgentCore Memory Store Identifier',
      exportName: `${environment}-agentcore-memory-id`,
    });

    new cdk.CfnOutput(this, 'MemoryAccessRoleArn', {
      value: this.memoryAccessRole.roleArn,
      description: 'IAM Role ARN for AgentCore Memory access',
      exportName: `${environment}-agentcore-memory-role-arn`,
    });

    if (enableEncryption) {
      new cdk.CfnOutput(this, 'MemoryEncryptionKeyArn', {
        value: this.encryptionKey.keyArn,
        description: 'KMS Key ARN for AgentCore Memory encryption',
        exportName: `${environment}-agentcore-memory-key-arn`,
      });
    }

    new cdk.CfnOutput(this, 'ShortTermRetentionDays', {
      value: this.shortTermRetentionDays.toString(),
      description: 'Short-term memory retention period in days',
    });

    new cdk.CfnOutput(this, 'LongTermRetentionDays', {
      value: this.longTermRetentionDays.toString(),
      description: 'Long-term memory retention period in days',
    });

    new cdk.CfnOutput(this, 'MemoryLogGroupName', {
      value: memoryLogGroup.logGroupName,
      description: 'CloudWatch Log Group for memory operations',
    });

    // Add tags for resource management
    cdk.Tags.of(this).add('Component', 'AgentCoreMemory');
    cdk.Tags.of(this).add('Environment', environment);
    cdk.Tags.of(this).add('ManagedBy', 'CDK');
  }

  /**
   * Grant a principal (Lambda, Agent) access to this memory store
   */
  public grantMemoryAccess(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: [
        'bedrock:GetAgentMemory',
        'bedrock:PutAgentMemory',
        'bedrock:DeleteAgentMemory',
        'bedrock:ListAgentMemories',
      ],
      resourceArns: [
        `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-memory/*`,
      ],
    });
  }

  /**
   * Grant read-only access to this memory store
   */
  public grantMemoryRead(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: [
        'bedrock:GetAgentMemory',
        'bedrock:ListAgentMemories',
      ],
      resourceArns: [
        `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-memory/*`,
      ],
    });
  }
}
