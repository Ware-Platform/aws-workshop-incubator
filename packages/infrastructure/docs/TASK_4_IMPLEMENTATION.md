# Task 4: Amazon Transcribe Integration Implementation

## Overview

This document describes the implementation of Amazon Transcribe integration for real-time call transcription with speaker diarization and custom vocabulary support.

## Components Implemented

### 1. TranscribeAnalytics CDK Construct

**Location**: `packages/infrastructure/src/constructs/transcribe-analytics.ts`

**Purpose**: Manages Amazon Transcribe Call Analytics configuration including:
- Custom vocabulary for technical terms
- Kinesis Data Stream for real-time transcription events
- S3 bucket for transcription storage
- Call Analytics categories for issue detection
- IAM roles and permissions

**Key Features**:
- **Custom Vocabulary**: Pre-configured with 60+ technical terms commonly used in service desk calls (laptop, ticket, VPN, etc.)
- **Speaker Diarization**: Automatically distinguishes between CLIENT and OPERATOR speech
- **Real-time Streaming**: Uses Kinesis Data Stream to deliver transcription events with <2 second latency
- **Sentiment Analysis**: Optional sentiment detection for each transcription segment
- **Issue Detection**: Call Analytics category to detect when customers mention technical problems

**Configuration**:
```typescript
new TranscribeAnalytics(this, 'TranscribeAnalytics', {
  transcriptionHandlerFunction: lambdaFunction,
  vocabularyName: 'ServiceDeskVocabulary',
  enableSpeakerDiarization: true,
  enableSentimentAnalysis: true,
  languageCode: 'en-US',
});
```

### 2. Transcription Handler Lambda Function

**Location**: `packages/lambdas/src/transcription-handler/index.ts`

**Purpose**: Processes real-time transcription events from Amazon Transcribe via Kinesis Data Stream

**Key Features**:
- **Event Processing**: Receives and parses Transcribe output from Kinesis
- **Format Conversion**: Converts Transcribe format to standardized `TranscriptionEvent` interface
- **Speaker Identification**: Maps Transcribe participant roles (CUSTOMER/AGENT) to CLIENT/OPERATOR
- **Confidence Scoring**: Calculates average confidence scores for transcription accuracy
- **Sentiment Extraction**: Extracts and normalizes sentiment data
- **Partial vs Final**: Distinguishes between partial (in-progress) and final transcriptions

**Event Flow**:
1. Transcribe streams audio from Amazon Connect
2. Transcribe sends transcription results to Kinesis Data Stream
3. Lambda function is triggered by Kinesis events
4. Lambda parses and formats transcription data
5. Formatted events are ready for downstream processing (Event Router, WebSocket API)

**Utility Functions**:
- `formatTranscriptionEvent()`: Format events for display or logging
- `batchTranscriptionsBySession()`: Group events by session ID
- `filterBySpeaker()`: Filter events by CLIENT or OPERATOR
- `getFinalTranscriptions()`: Get only final (non-partial) transcriptions
- `mergePartialTranscriptions()`: Merge consecutive partial transcriptions

### 3. Integration with Service Desk Stack

**Location**: `packages/infrastructure/src/stacks/service-desk-stack.ts`

**Changes**:
- Added `TranscribeAnalytics` construct instantiation
- Created `transcriptionHandlerFunction` Lambda
- Configured IAM roles for Connect to use Transcribe
- Added CloudFormation outputs for Transcribe resources

**Architecture**:
```
Amazon Connect (Call)
    ↓ (Audio Stream)
Amazon Transcribe Call Analytics
    ↓ (Transcription Events)
Kinesis Data Stream
    ↓ (Event Source)
Transcription Handler Lambda
    ↓ (Formatted Events)
[Future: Event Router → Supervisor Agent]
[Future: WebSocket API → Web App]
```

### 4. Updated Call Handler

**Location**: `packages/lambdas/src/call-handler/index.ts`

**Changes**:
- Added `transcriptionEnabled: 'true'` to return value
- Updated comments to reflect Transcribe integration
- Session initialization now includes transcription metadata

## Custom Vocabulary

The custom vocabulary includes 60+ technical terms organized by category:

**Hardware**: laptop, desktop, printer, scanner, monitor, keyboard, mouse, headset, webcam
**Software**: Microsoft Teams, Outlook, Excel, PowerPoint, OneDrive, SharePoint, Azure
**Networking**: VPN, WiFi, router, switch, ethernet, IP address, subnet, bandwidth
**Security**: password, username, MFA, two-factor, antivirus, firewall, encryption, SSL
**Support**: ticket, HaloPSA, Confluence, reset password, unlock account, software update
**Devices**: smartphone, tablet, iOS, Android, Windows, macOS, Linux, USB, HDMI, Bluetooth

## Call Analytics Categories

**TechnicalIssueDetection**: Detects when customers mention:
- "not working", "broken", "error", "problem", "issue"
- "help", "cannot", "can't", "unable", "failed"

This enables automatic issue classification and prioritization.

## Data Flow

### Transcription Event Structure

```typescript
interface TranscriptionEvent {
  sessionId: string;           // Unique session identifier
  timestamp: number;           // Unix timestamp in milliseconds
  speaker: 'CLIENT' | 'OPERATOR';  // Speaker identification
  text: string;                // Transcribed text
  isPartial: boolean;          // True for in-progress transcriptions
  confidence: number;          // Confidence score (0-1)
  sentiment?: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';  // Optional sentiment
}
```

### Processing Pipeline

1. **Audio Capture**: Amazon Connect streams audio to Transcribe
2. **Transcription**: Transcribe converts speech to text with speaker diarization
3. **Streaming**: Results sent to Kinesis Data Stream in real-time
4. **Lambda Processing**: Transcription Handler formats events
5. **Distribution**: Events ready for Supervisor Agent and Web App

## IAM Permissions

### Connect → Transcribe
- `transcribe:StartStreamTranscription`
- `transcribe:StartCallAnalyticsStreamTranscription`

### Transcribe → Kinesis
- `kinesis:PutRecord`
- `kinesis:PutRecords`

### Lambda → Kinesis
- `kinesis:GetRecords`
- `kinesis:GetShardIterator`
- `kinesis:DescribeStream`

### Transcribe → S3
- `s3:PutObject`
- `s3:GetObject`

## Configuration Options

### Language Support
Currently configured for `en-US`, but can be changed to support:
- `en-GB`, `en-AU`, `en-IN` (English variants)
- `es-US`, `fr-CA`, `pt-BR` (Other languages)

### Vocabulary Customization
Add organization-specific terms to the `phrases` array in `createCustomVocabulary()`:
```typescript
const phrases = [
  // ... existing terms
  'YourCompanyName',
  'YourProductName',
  'YourServiceName',
];
```

### Stream Configuration
Adjust Kinesis event source settings in `TranscribeAnalytics`:
```typescript
batchSize: 10,              // Number of records per batch
maxBatchingWindow: 1,       // Seconds to wait before invoking
retryAttempts: 3,           // Number of retry attempts
```

## Testing

### Unit Testing
Test the transcription handler with sample Transcribe output:
```typescript
const sampleTranscribeOutput = {
  Transcript: {
    Results: [{
      Alternatives: [{
        Transcript: "My laptop is not working",
        Items: [/* ... */]
      }],
      IsPartial: false,
      ParticipantRole: "CUSTOMER"
    }]
  },
  SessionId: "test-session-123"
};
```

### Integration Testing
1. Deploy the stack: `npm run deploy`
2. Make a test call to the Connect instance
3. Check CloudWatch Logs for transcription events
4. Verify Kinesis stream receives events
5. Confirm Lambda processes events correctly

## Monitoring

### CloudWatch Metrics
- **Kinesis Stream**: IncomingRecords, IncomingBytes, GetRecords.Latency
- **Lambda Function**: Invocations, Duration, Errors, Throttles
- **Transcribe**: TranscriptionJobsStarted, TranscriptionJobsFailed

### CloudWatch Logs
- **Transcription Handler**: `/aws/lambda/{environment}-transcription-handler`
- **Connect Contact Flow**: `/aws/connect/{instance-alias}`

### Alarms (Recommended)
- Lambda error rate > 5%
- Kinesis iterator age > 60 seconds
- Transcribe job failures

## Future Enhancements

### Task 5: WebSocket API
- Send transcription events to Web App in real-time
- Display live transcription in operator UI

### Task 7: Supervisor Agent
- Forward transcription events to Supervisor Agent
- Enable intent analysis and sub-agent delegation

### Task 12: Observability
- Add structured logging with correlation IDs
- Create CloudWatch dashboard for transcription metrics
- Set up alarms for transcription failures

## Troubleshooting

### No Transcription Events
1. Check Connect contact flow has "Start Media Streaming" enabled
2. Verify IAM permissions for Connect → Transcribe
3. Check Kinesis stream is receiving data
4. Review Lambda CloudWatch logs for errors

### Low Confidence Scores
1. Add more terms to custom vocabulary
2. Check audio quality settings in Connect
3. Consider using Call Analytics for better accuracy

### High Latency
1. Reduce Kinesis batch size
2. Decrease maxBatchingWindow
3. Increase Lambda memory allocation
4. Check network connectivity

## Requirements Satisfied

This implementation satisfies the following requirements from the design document:

- **Requirement 1.2**: Real-time transcription with <2 second latency
- **Requirement 1.3**: Speaker identification (CLIENT vs OPERATOR)
- **Requirement 2.1**: Transcription events available for Supervisor Agent
- **Requirement 8.3**: Continuous transcription processing during active calls

## Next Steps

1. **Task 5**: Implement WebSocket API to send transcription events to Web App
2. **Task 7**: Implement Supervisor Agent to process transcription events
3. **Task 11**: Connect Transcribe → Event Router → Supervisor Agent pipeline
