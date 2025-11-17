import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface OperatorAuthProps {
  /**
   * Environment name (dev, staging, prod)
   */
  environment: string;

  /**
   * Email domain for operator accounts (e.g., 'company.com')
   * Only emails from this domain will be allowed to sign up
   */
  allowedEmailDomain?: string;

  /**
   * Enable MFA for operator accounts
   * @default true
   */
  enableMfa?: boolean;

  /**
   * Password policy configuration
   */
  passwordPolicy?: cognito.PasswordPolicy;

  /**
   * Session duration in minutes
   * @default 480 (8 hours)
   */
  sessionDurationMinutes?: number;
}

/**
 * Construct for AWS Cognito Operator authentication
 * 
 * This construct creates:
 * - Cognito User Pool for Operators
 * - User groups (operators, supervisors, admins)
 * - App client for Web App integration
 * - Identity Pool for AWS resource access
 */
export class OperatorAuth extends Construct {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;
  public readonly identityPool: cognito.CfnIdentityPool;
  public readonly operatorGroup: cognito.CfnUserPoolGroup;
  public readonly supervisorGroup: cognito.CfnUserPoolGroup;
  public readonly adminGroup: cognito.CfnUserPoolGroup;
  public readonly authenticatedRole: iam.Role;
  public readonly unauthenticatedRole: iam.Role;

  constructor(scope: Construct, id: string, props: OperatorAuthProps) {
    super(scope, id);

    const {
      environment,
      allowedEmailDomain,
      enableMfa = true,
      sessionDurationMinutes = 480,
    } = props;

    // Create Cognito User Pool
    this.userPool = new cognito.UserPool(this, 'OperatorUserPool', {
      userPoolName: `${environment}-service-desk-operators`,
      selfSignUpEnabled: false, // Only admins can create operator accounts
      signInAliases: {
        email: true,
        username: false,
      },
      autoVerify: {
        email: true,
      },
      standardAttributes: {
        email: {
          required: true,
          mutable: false,
        },
        givenName: {
          required: true,
          mutable: true,
        },
        familyName: {
          required: true,
          mutable: true,
        },
      },
      customAttributes: {
        operatorId: new cognito.StringAttribute({
          minLen: 3,
          maxLen: 50,
          mutable: false,
        }),
        department: new cognito.StringAttribute({
          minLen: 1,
          maxLen: 100,
          mutable: true,
        }),
      },
      passwordPolicy: props.passwordPolicy || {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: cdk.Duration.days(3),
      },
      mfa: enableMfa ? cognito.Mfa.OPTIONAL : cognito.Mfa.OFF,
      mfaSecondFactor: {
        sms: false,
        otp: true, // TOTP (Time-based One-Time Password)
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      advancedSecurityMode: cognito.AdvancedSecurityMode.ENFORCED,
      deviceTracking: {
        challengeRequiredOnNewDevice: true,
        deviceOnlyRememberedOnUserPrompt: true,
      },
    });

    // Add email domain validation if specified
    if (allowedEmailDomain) {
      // Note: Email domain validation is typically done via Lambda trigger
      // This is a placeholder for the configuration
      const preSignUpTrigger = new cdk.aws_lambda.Function(this, 'PreSignUpTrigger', {
        runtime: cdk.aws_lambda.Runtime.NODEJS_20_X,
        handler: 'index.handler',
        code: cdk.aws_lambda.Code.fromInline(`
          exports.handler = async (event) => {
            const email = event.request.userAttributes.email;
            const allowedDomain = '${allowedEmailDomain}';
            
            if (!email.endsWith('@' + allowedDomain)) {
              throw new Error('Invalid email domain. Only ${allowedEmailDomain} emails are allowed.');
            }
            
            return event;
          };
        `),
        description: 'Validates email domain during sign-up',
      });

      this.userPool.addTrigger(cognito.UserPoolOperation.PRE_SIGN_UP, preSignUpTrigger);
    }

    // Create User Pool Client for Web App
    this.userPoolClient = this.userPool.addClient('WebAppClient', {
      userPoolClientName: `${environment}-web-app-client`,
      authFlows: {
        userPassword: true,
        userSrp: true,
        custom: false,
      },
      oAuth: {
        flows: {
          authorizationCodeGrant: true,
          implicitCodeGrant: false,
        },
        scopes: [
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.PROFILE,
        ],
        callbackUrls: [
          'http://localhost:3000/auth/callback',
          `https://${environment}-service-desk.example.com/auth/callback`,
        ],
        logoutUrls: [
          'http://localhost:3000',
          `https://${environment}-service-desk.example.com`,
        ],
      },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.minutes(sessionDurationMinutes),
      idTokenValidity: cdk.Duration.minutes(sessionDurationMinutes),
      refreshTokenValidity: cdk.Duration.days(30),
      enableTokenRevocation: true,
      generateSecret: false, // Public client (browser-based)
    });

    // Create User Pool Domain for hosted UI
    this.userPool.addDomain('UserPoolDomain', {
      cognitoDomain: {
        domainPrefix: `${environment}-service-desk-${cdk.Stack.of(this).account}`,
      },
    });

    // Create Identity Pool for AWS resource access
    this.identityPool = new cognito.CfnIdentityPool(this, 'IdentityPool', {
      identityPoolName: `${environment}_service_desk_operators`,
      allowUnauthenticatedIdentities: false,
      cognitoIdentityProviders: [
        {
          clientId: this.userPoolClient.userPoolClientId,
          providerName: this.userPool.userPoolProviderName,
        },
      ],
    });

    // Create IAM role for authenticated users
    this.authenticatedRole = new iam.Role(this, 'AuthenticatedRole', {
      roleName: `${environment}-operator-authenticated-role`,
      assumedBy: new iam.FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: {
            'cognito-identity.amazonaws.com:aud': this.identityPool.ref,
          },
          'ForAnyValue:StringLike': {
            'cognito-identity.amazonaws.com:amr': 'authenticated',
          },
        },
        'sts:AssumeRoleWithWebIdentity'
      ),
      description: 'IAM role for authenticated operators',
    });

    // Grant authenticated operators access to WebSocket API
    this.authenticatedRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['execute-api:Invoke'],
        resources: [
          `arn:aws:execute-api:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:*/${environment}/*`,
        ],
      })
    );

    // Create IAM role for unauthenticated users (minimal permissions)
    this.unauthenticatedRole = new iam.Role(this, 'UnauthenticatedRole', {
      roleName: `${environment}-operator-unauthenticated-role`,
      assumedBy: new iam.FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: {
            'cognito-identity.amazonaws.com:aud': this.identityPool.ref,
          },
          'ForAnyValue:StringLike': {
            'cognito-identity.amazonaws.com:amr': 'unauthenticated',
          },
        },
        'sts:AssumeRoleWithWebIdentity'
      ),
      description: 'IAM role for unauthenticated users (no access)',
    });

    // Attach roles to Identity Pool
    new cognito.CfnIdentityPoolRoleAttachment(this, 'IdentityPoolRoleAttachment', {
      identityPoolId: this.identityPool.ref,
      roles: {
        authenticated: this.authenticatedRole.roleArn,
        unauthenticated: this.unauthenticatedRole.roleArn,
      },
    });

    // Create user groups
    this.operatorGroup = new cognito.CfnUserPoolGroup(this, 'OperatorGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'operators',
      description: 'Standard operators who handle calls',
      precedence: 3,
    });

    this.supervisorGroup = new cognito.CfnUserPoolGroup(this, 'SupervisorGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'supervisors',
      description: 'Supervisors with additional monitoring capabilities',
      precedence: 2,
    });

    this.adminGroup = new cognito.CfnUserPoolGroup(this, 'AdminGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'admins',
      description: 'Administrators with full system access',
      precedence: 1,
    });

    // Stack outputs
    new cdk.CfnOutput(this, 'UserPoolId', {
      value: this.userPool.userPoolId,
      description: 'Cognito User Pool ID',
      exportName: `${environment}-user-pool-id`,
    });

    new cdk.CfnOutput(this, 'UserPoolArn', {
      value: this.userPool.userPoolArn,
      description: 'Cognito User Pool ARN',
      exportName: `${environment}-user-pool-arn`,
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: this.userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID for Web App',
      exportName: `${environment}-user-pool-client-id`,
    });

    new cdk.CfnOutput(this, 'IdentityPoolId', {
      value: this.identityPool.ref,
      description: 'Cognito Identity Pool ID',
      exportName: `${environment}-identity-pool-id`,
    });

    new cdk.CfnOutput(this, 'CognitoHostedUiUrl', {
      value: `https://${environment}-service-desk-${cdk.Stack.of(this).account}.auth.${cdk.Stack.of(this).region}.amazoncognito.com/login?client_id=${this.userPoolClient.userPoolClientId}&response_type=code&redirect_uri=http://localhost:3000/auth/callback`,
      description: 'Cognito Hosted UI URL for login',
    });

    // Add tags
    cdk.Tags.of(this.userPool).add('Environment', environment);
    cdk.Tags.of(this.userPool).add('Component', 'Authentication');
  }

  /**
   * Grant a Lambda function permission to validate JWT tokens
   */
  public grantTokenValidation(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: [
        'cognito-idp:GetUser',
        'cognito-idp:AdminGetUser',
        'cognito-idp:ListUsers',
      ],
      resourceArns: [this.userPool.userPoolArn],
    });
  }

  /**
   * Get the JWT issuer URL for token validation
   */
  public getJwtIssuer(): string {
    return `https://cognito-idp.${cdk.Stack.of(this).region}.amazonaws.com/${this.userPool.userPoolId}`;
  }

  /**
   * Get the JWKS URL for token validation
   */
  public getJwksUrl(): string {
    return `${this.getJwtIssuer()}/.well-known/jwks.json`;
  }
}
