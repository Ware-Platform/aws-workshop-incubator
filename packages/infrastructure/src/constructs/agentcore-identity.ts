import * as cdk from 'aws-cdk-lib';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface TokenVaultConfig {
  /**
   * Name of the token vault
   */
  name: string;

  /**
   * Description of the token vault
   */
  description: string;

  /**
   * Secret value (optional - can be set manually after deployment)
   */
  secretValue?: cdk.SecretValue;
}

export interface AgentCoreIdentityProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Token vault configurations for MCP servers
   */
  tokenVaults: TokenVaultConfig[];

  /**
   * Enable automatic rotation for secrets
   * Default: false
   */
  enableSecretRotation?: boolean;
}

export class AgentCoreIdentity extends Construct {
  public readonly identityStoreId: string;
  public readonly tokenVaults: Map<string, secretsmanager.ISecret>;
  public readonly identityAccessRole: iam.Role;

  constructor(scope: Construct, id: string, props: AgentCoreIdentityProps) {
    super(scope, id);

    const { environment, tokenVaults } = props;
    this.tokenVaults = new Map();

    // Create IAM role for agents to access AgentCore Identity
    this.identityAccessRole = new iam.Role(this, 'IdentityAccessRole', {
      roleName: `${environment}-agentcore-identity-access`,
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('bedrock.amazonaws.com'),
        new iam.ServicePrincipal('lambda.amazonaws.com')
      ),
      description: 'Role for agents to access AgentCore Identity and token vaults',
    });

    // Create token vaults (Secrets Manager secrets) for each MCP server
    tokenVaults.forEach((vaultConfig) => {
      const secretName = `${environment}/agentcore/identity/${vaultConfig.name}`;
      
      const secret = new secretsmanager.Secret(this, `TokenVault-${vaultConfig.name}`, {
        secretName,
        description: vaultConfig.description,
        secretObjectValue: vaultConfig.secretValue
          ? { token: vaultConfig.secretValue }
          : undefined,
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      });

      // Store reference to the secret
      this.tokenVaults.set(vaultConfig.name, secret);

      // Grant read access to the identity access role
      secret.grantRead(this.identityAccessRole);

      // Output the secret ARN
      new cdk.CfnOutput(this, `TokenVault-${vaultConfig.name}-Arn`, {
        value: secret.secretArn,
        description: `Token vault ARN for ${vaultConfig.name}`,
        exportName: `${environment}-token-vault-${vaultConfig.name}-arn`,
      });
    });

    // Grant permissions to access AgentCore Identity service
    this.identityAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'bedrock:GetAgentIdentity',
          'bedrock:ListAgentIdentities',
          'bedrock:InvokeAgent',
        ],
        resources: [
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent/*`,
          `arn:aws:bedrock:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:agent-identity/*`,
        ],
      })
    );

    // Add CloudWatch Logs permissions
    this.identityAccessRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'logs:CreateLogGroup',
          'logs:CreateLogStream',
          'logs:PutLogEvents',
        ],
        resources: [
          `arn:aws:logs:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:log-group:/aws/bedrock/agentcore/identity/*`,
        ],
      })
    );

    // Create CloudWatch Log Group for identity operations
    const identityLogGroup = new logs.LogGroup(this, 'IdentityLogGroup', {
      logGroupName: `/aws/bedrock/agentcore/identity/${environment}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Generate identity store identifier
    this.identityStoreId = `${environment}-service-desk-identity`;

    // Stack outputs
    new cdk.CfnOutput(this, 'IdentityStoreId', {
      value: this.identityStoreId,
      description: 'AgentCore Identity Store Identifier',
      exportName: `${environment}-agentcore-identity-id`,
    });

    new cdk.CfnOutput(this, 'IdentityAccessRoleArn', {
      value: this.identityAccessRole.roleArn,
      description: 'IAM Role ARN for AgentCore Identity access',
      exportName: `${environment}-agentcore-identity-role-arn`,
    });

    new cdk.CfnOutput(this, 'IdentityLogGroupName', {
      value: identityLogGroup.logGroupName,
      description: 'CloudWatch Log Group for identity operations',
    });

    // Add tags
    cdk.Tags.of(this).add('Component', 'AgentCoreIdentity');
    cdk.Tags.of(this).add('Environment', environment);
    cdk.Tags.of(this).add('ManagedBy', 'CDK');
  }

  /**
   * Get a token vault secret by name
   */
  public getTokenVault(name: string): secretsmanager.ISecret | undefined {
    return this.tokenVaults.get(name);
  }

  /**
   * Grant a principal access to a specific token vault
   */
  public grantTokenVaultAccess(grantee: iam.IGrantable, vaultName: string): iam.Grant {
    const secret = this.tokenVaults.get(vaultName);
    if (!secret) {
      throw new Error(`Token vault '${vaultName}' not found`);
    }
    return secret.grantRead(grantee);
  }

  /**
   * Grant a principal access to all token vaults
   */
  public grantAllTokenVaultsAccess(grantee: iam.IGrantable): void {
    this.tokenVaults.forEach((secret) => {
      secret.grantRead(grantee);
    });
  }
}
