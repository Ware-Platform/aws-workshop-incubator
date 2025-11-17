# Security and Compliance Implementation

This document describes the security and compliance features implemented for the AgentCore Service Desk system.

## Overview

The system implements comprehensive security controls including:
- Operator authentication with AWS Cognito
- Data encryption at rest and in transit
- Automated data retention and deletion policies
- Comprehensive audit logging with CloudTrail

## 1. Operator Authentication (AWS Cognito)

### Components

- **User Pool**: Manages operator accounts with email-based authentication
- **User Pool Client**: Web app integration for authentication flows
- **Identity Pool**: Provides AWS credentials for authenticated operators
- **User Groups**: Role-based access control (operators, supervisors, admins)
- **Lambda Authorizer**: JWT token validation for WebSocket API

### Features

#### Multi-Factor Authentication (MFA)
- TOTP (Time-based One-Time Password) support
- Optional MFA for enhanced security
- Device tracking and remember device functionality

#### Password Policy
- Minimum 12 characters
- Requires uppercase, lowercase, digits, and symbols
- Temporary password validity: 3 days
- Advanced security mode enabled for threat detection

#### Session Management
- Access token validity: 8 hours (configurable)
- Refresh token validity: 30 days
- Token revocation enabled
- Automatic session cleanup

#### User Groups and Permissions

1. **Operators** (Precedence: 3)
   - Handle incoming calls
   - View transcriptions and insights
   - Access call history

2. **Supervisors** (Precedence: 2)
   - All operator permissions
   - Monitor active calls
   - View team performance metrics

3. **Admins** (Precedence: 1)
   - All supervisor permissions
   - Manage user accounts
   - Configure system settings
   - Access audit logs

### WebSocket API Authorization

The WebSocket API uses a Lambda authorizer to validate JWT tokens:

```typescript
// Token can be provided via:
// 1. Query string: wss://api.example.com?token=<jwt>
// 2. Authorization header: Authorization: Bearer <jwt>
```

The authorizer:
- Verifies JWT signature using Cognito JWKS
- Validates token expiration
- Checks token audience (client ID)
- Extracts user information (username, groups)
- Returns IAM policy (Allow/Deny)

### Environment Variables

Add to Web App `.env.local`:

```bash
NEXT_PUBLIC_COGNITO_USER_POOL_ID=us-east-1_XXXXXXXXX
NEXT_PUBLIC_COGNITO_CLIENT_ID=your-client-id
NEXT_PUBLIC_COGNITO_IDENTITY_POOL_ID=us-east-1:xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
NEXT_PUBLIC_COGNITO_REGION=us-east-1
```

### User Management

#### Creating Operators

```bash
# Via AWS CLI
aws cognito-idp admin-create-user \
  --user-pool-id <pool-id> \
  --username operator@example.com \
  --user-attributes Name=email,Value=operator@example.com \
                     Name=given_name,Value=John \
                     Name=family_name,Value=Doe \
                     Name=custom:operatorId,Value=OP001 \
                     Name=custom:department,Value=Support \
  --temporary-password TempPass123! \
  --message-action SUPPRESS

# Add to operators group
aws cognito-idp admin-add-user-to-group \
  --user-pool-id <pool-id> \
  --username operator@example.com \
  --group-name operators
```

#### Enabling MFA

```bash
# Set MFA preference for user
aws cognito-idp admin-set-user-mfa-preference \
  --user-pool-id <pool-id> \
  --username operator@example.com \
  --software-token-mfa-settings Enabled=true,PreferredMfa=true
```

## 2. Data Encryption

### KMS Master Key

A Customer Managed Key (CMK) is created for encrypting all sensitive data:

- **Key Rotation**: Enabled (automatic annual rotation)
- **Deletion Window**: 30 days
- **Key Policy**: Grants access to AWS services (DynamoDB, S3, Lambda, Bedrock, Transcribe)

### Encryption at Rest

#### DynamoDB Tables
- **Connections Table**: AWS-managed encryption
- **Session Data**: Encrypted with KMS master key
- **Point-in-Time Recovery**: Enabled

#### S3 Buckets
- **Call Recordings**: KMS encryption with master key
- **CloudTrail Logs**: S3-managed encryption (SSE-S3)
- **Versioning**: Enabled for audit trail
- **Public Access**: Blocked

#### AgentCore Memory
- **Short-term Memory**: KMS encryption
- **Long-term Memory**: KMS encryption
- **Retention**: Configurable (default: 90 days)

### Encryption in Transit

All API endpoints enforce TLS 1.2+:

- **WebSocket API**: WSS (WebSocket Secure)
- **REST APIs**: HTTPS only
- **S3 Access**: SSL/TLS enforced via bucket policy
- **Lambda Invocations**: Encrypted by default

### S3 Bucket Policies

Call recordings bucket enforces:

1. **Encryption Requirement**:
   ```json
   {
     "Effect": "Deny",
     "Action": "s3:PutObject",
     "Condition": {
       "StringNotEquals": {
         "s3:x-amz-server-side-encryption": "aws:kms"
       }
     }
   }
   ```

2. **TLS Requirement**:
   ```json
   {
     "Effect": "Deny",
     "Action": "s3:*",
     "Condition": {
       "Bool": {
         "aws:SecureTransport": "false"
       }
     }
   }
   ```

## 3. Data Retention and Deletion

### Automated Data Cleanup

A scheduled Lambda function runs daily at 2 AM UTC to delete expired data:

#### Cleanup Targets

1. **DynamoDB Sessions**
   - Retention: 90 days (configurable)
   - Cleanup: Scans for sessions with `endTime < cutoff`
   - Deletion: Individual item deletion

2. **AgentCore Memory**
   - Short-term: 1 day
   - Long-term: 90 days (configurable)
   - Cleanup: Via Bedrock API (when available)

3. **S3 Call Recordings**
   - Retention: 90 days
   - Lifecycle Policy:
     - Days 0-30: Standard storage
     - Days 30-60: Infrequent Access (IA)
     - Days 60-90: Glacier
     - Day 90: Automatic deletion

#### Schedule Configuration

```typescript
// Default: Daily at 2 AM UTC
cleanupSchedule: 'cron(0 2 * * ? *)'

// Custom schedules:
// Every 6 hours: 'cron(0 */6 * * ? *)'
// Weekly: 'cron(0 2 ? * SUN *)'
// Monthly: 'cron(0 2 1 * ? *)'
```

### GDPR-Compliant Deletion

A dedicated Lambda function provides on-demand data deletion:

#### API Endpoint

```bash
# Function URL (IAM authenticated)
POST https://<function-url>.lambda-url.<region>.on.aws/

# Request body
{
  "sessionId": "session-123",
  "userId": "user-456",
  "phoneNumber": "+1234567890"
}

# Response
{
  "success": true,
  "message": "Data deleted successfully"
}
```

#### Deletion Scope

When invoked, the function deletes:
- Session data from DynamoDB
- Memory data from AgentCore
- Call recordings from S3
- Transcription logs

#### Audit Trail

All GDPR deletion requests are:
- Logged to CloudWatch (1-year retention)
- Captured in CloudTrail
- Timestamped with requester information

### Manual Deletion

```bash
# Invoke GDPR deletion function
aws lambda invoke \
  --function-name <env>-gdpr-delete \
  --payload '{"sessionId":"session-123"}' \
  response.json

# Check response
cat response.json
```

## 4. Audit Logging (CloudTrail)

Comprehensive audit logging is already implemented. See [AUDIT_LOGGING.md](./AUDIT_LOGGING.md) for details.

### Key Features

- All API calls captured
- 90-day retention
- CloudWatch Insights queries
- S3 log storage with lifecycle policies
- Insights for unusual activity detection

## Security Best Practices

### 1. Principle of Least Privilege

- IAM roles grant minimum required permissions
- User groups enforce role-based access
- Lambda functions have scoped execution roles

### 2. Defense in Depth

- Multiple layers of security controls
- Encryption at rest and in transit
- Network isolation (VPC for sensitive resources)
- API Gateway throttling and rate limiting

### 3. Monitoring and Alerting

Recommended CloudWatch alarms:

```bash
# Unauthorized access attempts
aws cloudwatch put-metric-alarm \
  --alarm-name unauthorized-access \
  --metric-name UnauthorizedAPICalls \
  --threshold 5 \
  --comparison-operator GreaterThanThreshold

# Failed authentication attempts
aws cloudwatch put-metric-alarm \
  --alarm-name failed-auth \
  --metric-name FailedAuthentications \
  --threshold 10 \
  --comparison-operator GreaterThanThreshold

# Data deletion events
aws cloudwatch put-metric-alarm \
  --alarm-name data-deletion \
  --metric-name DataDeletionEvents \
  --threshold 1 \
  --comparison-operator GreaterThanThreshold
```

### 4. Regular Security Reviews

- Review IAM policies quarterly
- Audit user access monthly
- Review CloudTrail logs weekly
- Update dependencies regularly
- Conduct penetration testing annually

## Compliance

### GDPR Compliance

- **Right to Access**: Query API for user data
- **Right to Deletion**: GDPR deletion function
- **Data Minimization**: Only necessary data collected
- **Retention Limits**: Automatic deletion after 90 days
- **Audit Trail**: Complete logging of data access

### SOC 2 Compliance

- **Access Control**: Cognito authentication
- **Encryption**: KMS for data at rest
- **Monitoring**: CloudTrail and CloudWatch
- **Incident Response**: Automated alerting
- **Change Management**: Infrastructure as Code (CDK)

### HIPAA Compliance (if applicable)

- **Encryption**: FIPS 140-2 compliant KMS
- **Access Logs**: Comprehensive audit trail
- **Data Retention**: Configurable retention periods
- **Breach Notification**: CloudWatch alarms

## Cost Optimization

### Estimated Monthly Costs

For 100 calls/day:

- **Cognito**: $0 (first 50,000 MAUs free)
- **KMS**: $1/month (key) + $0.03/10,000 requests
- **CloudTrail**: $2/month
- **S3 Storage**: $5-10/month (with lifecycle)
- **Lambda**: $5/month (cleanup + authorizer)
- **Total**: ~$13-18/month

### Optimization Tips

1. Use AWS-managed encryption where possible
2. Implement lifecycle policies for S3
3. Adjust retention periods based on requirements
4. Use Lambda reserved concurrency for predictable costs
5. Enable S3 Intelligent-Tiering for automatic optimization

## Troubleshooting

### Authentication Issues

```bash
# Check Cognito user status
aws cognito-idp admin-get-user \
  --user-pool-id <pool-id> \
  --username operator@example.com

# Check user groups
aws cognito-idp admin-list-groups-for-user \
  --user-pool-id <pool-id> \
  --username operator@example.com

# Test JWT token
aws cognito-idp initiate-auth \
  --auth-flow USER_PASSWORD_AUTH \
  --client-id <client-id> \
  --auth-parameters USERNAME=operator@example.com,PASSWORD=password
```

### Encryption Issues

```bash
# Check KMS key status
aws kms describe-key --key-id <key-id>

# List key grants
aws kms list-grants --key-id <key-id>

# Test encryption
aws kms encrypt \
  --key-id <key-id> \
  --plaintext "test data" \
  --output text --query CiphertextBlob
```

### Data Cleanup Issues

```bash
# Check cleanup function logs
aws logs tail /aws/lambda/<env>-data-cleanup --follow

# Manually invoke cleanup
aws lambda invoke \
  --function-name <env>-data-cleanup \
  response.json

# Check DynamoDB for old sessions
aws dynamodb scan \
  --table-name service-desk-connections-<env> \
  --filter-expression "endTime < :cutoff" \
  --expression-attribute-values '{":cutoff":{"N":"<timestamp>"}}'
```

## References

- [AWS Cognito Documentation](https://docs.aws.amazon.com/cognito/)
- [AWS KMS Best Practices](https://docs.aws.amazon.com/kms/latest/developerguide/best-practices.html)
- [GDPR Compliance on AWS](https://aws.amazon.com/compliance/gdpr-center/)
- [AWS Security Best Practices](https://docs.aws.amazon.com/security/)
- [CloudTrail Documentation](./AUDIT_LOGGING.md)

