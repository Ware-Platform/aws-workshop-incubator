# CloudTrail Audit Logging

This document describes the CloudTrail audit logging implementation for the AgentCore Service Desk system.

## Overview

The system uses AWS CloudTrail to capture all API calls made across the infrastructure, providing comprehensive audit trails for security, compliance, and troubleshooting purposes.

## Architecture

### Components

1. **CloudTrail Trail**: Captures all management events and selected data events
2. **S3 Bucket**: Stores CloudTrail logs with lifecycle policies for cost optimization
3. **CloudWatch Logs**: Provides real-time log analysis and querying capabilities
4. **CloudWatch Insights Queries**: Pre-configured queries for common audit reports

### Features

- **Management Events**: All API calls to AWS services
- **Data Events**: Lambda function invocations (optional)
- **Insights**: Automatic detection of unusual API activity
- **File Validation**: Ensures log integrity
- **Encryption**: S3-managed encryption for log storage
- **Retention**: 90-day retention with automatic lifecycle transitions

## S3 Bucket Lifecycle

The CloudTrail log bucket implements the following lifecycle policy:

1. **Days 0-30**: Standard storage
2. **Days 30-60**: Transition to Infrequent Access (IA)
3. **Days 60-90**: Transition to Glacier
4. **Day 90**: Automatic deletion

## CloudWatch Insights Queries

The following pre-configured queries are available in CloudWatch Logs Insights:

### 1. API Calls by User

Lists all API calls grouped by user and event name.

```
fields @timestamp, userIdentity.principalId, eventName, sourceIPAddress, errorCode
| filter eventType = "AwsApiCall"
| stats count() by userIdentity.principalId, eventName
| sort count desc
```

### 2. Failed API Calls

Shows all failed API calls with error details.

```
fields @timestamp, userIdentity.principalId, eventName, errorCode, errorMessage, sourceIPAddress
| filter errorCode != ""
| sort @timestamp desc
| limit 100
```

### 3. Lambda Invocations

Tracks Lambda function invocations and their status.

```
fields @timestamp, userIdentity.principalId, requestParameters.functionName, responseElements.statusCode
| filter eventName = "Invoke" and eventSource = "lambda.amazonaws.com"
| stats count() by requestParameters.functionName
| sort count desc
```

### 4. AgentCore API Calls

Monitors all AgentCore and Bedrock API calls.

```
fields @timestamp, eventName, userIdentity.principalId, requestParameters, responseElements
| filter eventSource = "bedrock.amazonaws.com" or eventSource = "agentcore.amazonaws.com"
| sort @timestamp desc
| limit 100
```

### 5. DynamoDB Access Patterns

Analyzes DynamoDB access patterns by table and operation.

```
fields @timestamp, eventName, userIdentity.principalId, requestParameters.tableName
| filter eventSource = "dynamodb.amazonaws.com"
| stats count() by eventName, requestParameters.tableName
| sort count desc
```

### 6. Unauthorized Access Attempts

Identifies unauthorized access attempts and permission denials.

```
fields @timestamp, userIdentity.principalId, eventName, sourceIPAddress, errorCode, errorMessage
| filter errorCode = "AccessDenied" or errorCode = "UnauthorizedOperation" or errorCode = "Forbidden"
| sort @timestamp desc
| limit 100
```

### 7. IAM Role Assumptions

Tracks IAM role assumption events for security monitoring.

```
fields @timestamp, userIdentity.principalId, requestParameters.roleArn, sourceIPAddress
| filter eventName = "AssumeRole"
| sort @timestamp desc
| limit 100
```

### 8. WebSocket Activity

Monitors API Gateway WebSocket API activity.

```
fields @timestamp, eventName, userIdentity.principalId, requestParameters.apiId
| filter eventSource = "apigateway.amazonaws.com"
| sort @timestamp desc
```

### 9. Transcribe API Usage

Tracks Amazon Transcribe API usage.

```
fields @timestamp, eventName, userIdentity.principalId, requestParameters
| filter eventSource = "transcribe.amazonaws.com"
| stats count() by eventName
| sort count desc
```

### 10. Security-Sensitive Events

Monitors security-sensitive operations like deletions and policy changes.

```
fields @timestamp, eventName, userIdentity.principalId, sourceIPAddress, errorCode
| filter eventName in ["DeleteBucket", "DeleteTable", "DeleteFunction", "PutBucketPolicy", "PutUserPolicy", "CreateAccessKey", "DeleteAccessKey"]
| sort @timestamp desc
| limit 100
```

## Accessing Audit Logs

### Via AWS Console

1. **CloudTrail Console**:
   - Navigate to AWS CloudTrail
   - Select the trail: `{environment}-service-desk-audit-trail`
   - View event history

2. **CloudWatch Logs Insights**:
   - Navigate to CloudWatch > Logs Insights
   - Select log group: `/aws/cloudtrail/{environment}-service-desk`
   - Choose a pre-configured query or write custom queries

3. **S3 Console**:
   - Navigate to S3
   - Open bucket: `{account-id}-{environment}-cloudtrail-logs`
   - Browse logs by date and time

### Via AWS CLI

```bash
# Query recent events
aws cloudtrail lookup-events \
  --lookup-attributes AttributeKey=EventName,AttributeValue=Invoke \
  --max-results 10

# Download logs from S3
aws s3 sync s3://{account-id}-{environment}-cloudtrail-logs ./local-logs/

# Query CloudWatch Logs
aws logs start-query \
  --log-group-name /aws/cloudtrail/{environment}-service-desk \
  --start-time $(date -u -d '1 hour ago' +%s) \
  --end-time $(date -u +%s) \
  --query-string 'fields @timestamp, eventName | filter errorCode != ""'
```

## Compliance and Security

### Data Retention

- **CloudWatch Logs**: 90 days
- **S3 Logs**: 90 days (with lifecycle transitions)
- **Noncurrent Versions**: 30 days

### Encryption

- **In Transit**: TLS 1.2+
- **At Rest**: S3-managed encryption (SSE-S3)
- **Log Validation**: Enabled for integrity verification

### Access Control

- S3 bucket has public access blocked
- IAM policies restrict access to authorized users only
- CloudTrail logs are versioned for audit trail preservation

## Monitoring and Alerts

### CloudTrail Insights

Automatically detects unusual API activity:
- **API Call Rate**: Unusual spikes in API calls
- **API Error Rate**: Unusual increases in error rates

### Recommended Alarms

Create CloudWatch alarms for:
1. Unauthorized API calls (AccessDenied errors)
2. Root account usage
3. IAM policy changes
4. Security group modifications
5. S3 bucket policy changes

Example alarm creation:

```bash
aws cloudwatch put-metric-alarm \
  --alarm-name unauthorized-api-calls \
  --alarm-description "Alert on unauthorized API calls" \
  --metric-name UnauthorizedAPICalls \
  --namespace CloudTrailMetrics \
  --statistic Sum \
  --period 300 \
  --threshold 5 \
  --comparison-operator GreaterThanThreshold \
  --evaluation-periods 1
```

## Troubleshooting

### Common Issues

1. **No logs appearing in CloudWatch**:
   - Check CloudTrail trail status
   - Verify IAM role permissions for CloudWatch Logs
   - Check CloudWatch Logs group exists

2. **S3 bucket access denied**:
   - Verify bucket policy allows CloudTrail service
   - Check IAM permissions for accessing the bucket

3. **High costs**:
   - Review data event logging settings
   - Adjust retention periods
   - Consider filtering specific event types

### Verification

Verify CloudTrail is working:

```bash
# Check trail status
aws cloudtrail get-trail-status --name {environment}-service-desk-audit-trail

# List recent events
aws cloudtrail lookup-events --max-results 5

# Check S3 bucket for logs
aws s3 ls s3://{account-id}-{environment}-cloudtrail-logs/
```

## Cost Optimization

### Estimated Costs

For a typical deployment with 100 calls/day:

- **CloudTrail**: ~$2/month (management events)
- **S3 Storage**: ~$5-10/month (with lifecycle transitions)
- **CloudWatch Logs**: ~$5-10/month
- **Total**: ~$12-22/month

### Optimization Tips

1. **Disable data events** if not needed (reduces costs significantly)
2. **Adjust retention periods** based on compliance requirements
3. **Use lifecycle policies** to transition to cheaper storage classes
4. **Filter events** to only capture relevant API calls
5. **Archive old logs** to Glacier for long-term retention

## Integration with Other Services

### AWS Security Hub

CloudTrail integrates with Security Hub for centralized security findings.

### AWS Config

Use AWS Config rules to monitor CloudTrail configuration compliance.

### Amazon GuardDuty

GuardDuty analyzes CloudTrail logs for threat detection.

## References

- [AWS CloudTrail Documentation](https://docs.aws.amazon.com/cloudtrail/)
- [CloudWatch Logs Insights Query Syntax](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_QuerySyntax.html)
- [CloudTrail Best Practices](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/best-practices-security.html)
