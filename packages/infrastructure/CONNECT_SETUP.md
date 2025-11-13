# Amazon Connect Setup Guide

This guide explains how to complete the Amazon Connect instance setup after CDK deployment.

## Overview

The CDK stack creates:
- Amazon Connect instance with managed identity
- Contact flow that routes calls to operators
- Lambda function integration for call initialization
- Media streaming configuration for Transcribe integration
- Service desk queue and routing profile

## Post-Deployment Steps

### 1. Claim a Phone Number

After the CDK stack is deployed, you need to claim a phone number in the Amazon Connect console:

1. Open the AWS Console and navigate to Amazon Connect
2. Select your instance (the instance alias is in the CDK outputs)
3. Go to **Channels** → **Phone numbers**
4. Click **Claim a number**
5. Choose either:
   - **DID (Direct Inward Dial)**: A local phone number
   - **Toll-free**: A toll-free number (1-800, 1-888, etc.)
6. Select your country and search for available numbers
7. Choose a number and click **Claim**

### 2. Associate Phone Number with Contact Flow

1. After claiming the number, click on it to edit
2. Under **Contact flow / IVR**, select the contact flow created by CDK:
   - Flow name: `ServiceDeskInboundFlow`
3. Click **Save**

### 3. Create Operator Users

1. In the Amazon Connect console, go to **Users** → **User management**
2. Click **Add new users**
3. Create operator accounts with:
   - Username and password
   - Routing profile: `OperatorRoutingProfile` (created by CDK)
   - Security profile: `Agent` (built-in)
4. Operators can now log in to the Connect Contact Control Panel (CCP)

### 4. Enable Media Streaming for Transcribe

The contact flow is already configured to start media streaming. To verify:

1. Go to **Contact flows** in the Connect console
2. Open `ServiceDeskInboundFlow`
3. Verify the flow contains:
   - **Invoke AWS Lambda function** block (calls the call-handler Lambda)
   - **Start media streaming** block (enables audio streaming)
   - **Transfer to queue** block (routes to ServiceDeskQueue)

### 5. Test the Setup

1. Have an operator log in to the CCP:
   - URL: `https://<instance-alias>.my.connect.aws/ccp-v2/`
   - Set status to "Available"
2. Call the claimed phone number
3. The operator should receive the call
4. Check CloudWatch Logs for the call-handler Lambda to verify it was invoked

## Contact Flow Details

The deployed contact flow performs the following steps:

```
1. Invoke Lambda (InitializeCall)
   ↓
2. Start Media Streaming (for Transcribe)
   ↓
3. Set Queue (ServiceDeskQueue)
   ↓
4. Transfer to Queue
   ↓
5. Disconnect (when call ends)
```

### Lambda Integration

The `call-handler` Lambda function is invoked when a call is answered and receives:
- Contact ID
- Customer phone number
- System phone number
- Instance ARN

It returns:
- Session ID
- Contact ID
- Customer phone number
- Timestamp
- Status

### Media Streaming

Media streaming is configured to capture:
- Customer audio (CLIENT)
- Agent audio (OPERATOR)

This audio stream will be consumed by Amazon Transcribe in a future task.

## Configuration

The Connect instance configuration is managed through the environment config:

```typescript
connect: {
  instanceAlias: 'service-desk-dev', // or staging/prod
}
```

## Troubleshooting

### Phone Number Not Available
- Try different area codes or regions
- Check AWS service quotas for phone numbers

### Operators Can't Receive Calls
- Verify operator is logged in to CCP
- Check operator status is "Available"
- Verify routing profile is assigned correctly

### Lambda Not Invoked
- Check Lambda function permissions in IAM
- Verify Lambda association in Connect console
- Check CloudWatch Logs for errors

### Media Streaming Not Working
- Verify contact flow has "Start media streaming" block
- Check Kinesis Video Streams permissions
- Ensure instance has streaming enabled in attributes

## Next Steps

After completing this setup:
1. Task 4: Implement Amazon Transcribe integration to consume the media stream
2. Task 5: Build WebSocket API for real-time communication with Web App
3. Configure AgentCore services for agent orchestration

## Resources

- [Amazon Connect Documentation](https://docs.aws.amazon.com/connect/)
- [Contact Flow Language Reference](https://docs.aws.amazon.com/connect/latest/adminguide/flow-language.html)
- [Media Streaming Guide](https://docs.aws.amazon.com/connect/latest/adminguide/customer-voice-streams.html)

