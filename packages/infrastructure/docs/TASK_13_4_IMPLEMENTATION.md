# Task 13.4 Implementation: CloudTrail Audit Logging

## Overview

Implemented comprehensive CloudTrail audit logging for the AgentCore Service Desk system to capture all API calls, provide audit trails for compliance, and enable security monitoring.

## Implementation Details

### 1. Created AuditTrail Construct

**File**: `packages/infrastructure/src/constructs/audit-trail.ts`

The construct provides:
- CloudTrail trail configuration with management events
- S3 bucket for log storage with lifecycle policies
- CloudWatch Logs integration for real-time analysis
- 10 pre-configured CloudWatch Insights queries
- Encryption and security best practices

### 2. Integrated into Main Stack

**File**: `packages/infrastructure/src/stacks/service-desk-stack.ts`

Added AuditTrail to the ServiceDeskStack with:
- Environment-specific configuration
- 90-day retention policy
- Data events enabled for Lambda functions
- CloudTrail Insights for anomaly detection
- Lambda function event selectors for detailed audit logging

### 3. Created Documentation

**File**: `packages/infrastructure/docs/AUDIT_LOGGING.md`

Comprehensive documentation covering:
- Architecture and components
- S3 lifecycle policies
- 10 CloudWatch Insights queries for audit reports
- Access methods (Console, CLI)
- Compliance and security considerations
- Cost optimization strategies
- Troubleshooting guide

## Features Implemented

### CloudTrail Configuration
- Multi-region trail disabled (single region deployment)
- Management events: ALL (read and write)
- File validation enabled for log integrity
- CloudTrail Insights enabled for API call rate and error rate anomalies

### S3 Log Storage
- Bucket name: `{account-id}-{environment}-cloudtrail-logs`
- Encryption: S3-managed (SSE-S3)
- Versioning enabled
- Public access blocked
- Lifecycle policy:
  - Days 0-30: Standard storage
  - Days 30-60: Infrequent Access
  - Days 60-90: Glacier
  - Day 90+: Automatic deletion

### CloudWatch Logs Integration
- Log group: `/aws/cloudtrail/{environment}-service-desk`
- Retention: 90 days
- Real-time log delivery from CloudTrail

### CloudWatch Insights Queries

1. **API Calls by User** - Track all API calls grouped by user
2. **Failed API Calls** - Monitor failed operations with error details
3. **Lambda Invocations** - Track Lambda function usage
4. **AgentCore API Calls** - Monitor Bedrock/AgentCore operations
5. **DynamoDB Access** - Analyze database access patterns
6. **Unauthorized Access** - Detect permission denials
7. **IAM Role Assumptions** - Track role assumption events
8. **WebSocket Activity** - Monitor API Gateway WebSocket usage
9. **Transcribe Usage** - Track transcription service usage
10. **Security Events** - Monitor sensitive operations (deletions, policy changes)

## Stack Outputs

Added CloudFormation outputs:
- `CloudTrailLogBucket` - S3 bucket name for audit logs
- `CloudTrailLogGroup` - CloudWatch Logs group name
- `CloudTrailName` - CloudTrail trail ARN
- `CloudWatchInsightsUrl` - Direct link to CloudWatch Insights console

## Requirements Satisfied

**Requirement 7.4**: System administrator monitoring and observability
- ✅ Enable CloudTrail for all API calls
- ✅ Configure CloudTrail log delivery to S3
- ✅ Create CloudWatch Insights queries for audit reports

## Testing Recommendations

1. Deploy the stack and verify CloudTrail is active
2. Make test API calls and verify they appear in CloudWatch Logs
3. Run CloudWatch Insights queries to validate log format
4. Verify S3 bucket lifecycle policies are applied
5. Check CloudTrail Insights for anomaly detection

## Cost Estimate

For typical usage (100 calls/day):
- CloudTrail: ~$2/month
- S3 Storage: ~$5-10/month
- CloudWatch Logs: ~$5-10/month
- **Total**: ~$12-22/month

## Next Steps

1. Deploy the infrastructure changes
2. Configure CloudWatch alarms for security events
3. Set up notifications for unauthorized access attempts
4. Review and customize Insights queries based on operational needs
5. Integrate with AWS Security Hub for centralized security monitoring
