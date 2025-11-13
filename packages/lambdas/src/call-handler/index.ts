import { ConnectContactFlowEvent, ConnectContactFlowResult } from 'aws-lambda';

/**
 * Lambda function triggered by Amazon Connect when a call is answered
 * This function initializes the call session and starts the transcription process
 */
export const handler = async (
  event: ConnectContactFlowEvent
): Promise<ConnectContactFlowResult> => {
  console.log('Call Handler invoked:', JSON.stringify(event, null, 2));

  try {
    const contactId = event.Details.ContactData.ContactId;
    const customerPhoneNumber = event.Details.ContactData.CustomerEndpoint?.Address || 'Unknown';
    const systemPhoneNumber = event.Details.ContactData.SystemEndpoint?.Address || 'Unknown';
    const initialContactId = event.Details.ContactData.InitialContactId;
    const instanceArn = event.Details.ContactData.InstanceARN;

    // Generate session ID
    const sessionId = `session-${contactId}-${Date.now()}`;

    console.log('Call details:', {
      sessionId,
      contactId,
      customerPhoneNumber,
      systemPhoneNumber,
      initialContactId,
      instanceArn,
    });

    // TODO: In future tasks, this will:
    // 1. Create session in DynamoDB
    // 2. Initialize AgentCore Memory session
    // 3. Send session_start message to WebSocket API

    // Transcribe streaming is now configured via Connect contact flow
    // The contact flow enables media streaming which feeds into Transcribe
    // Transcription events are sent to Kinesis and processed by transcription-handler Lambda

    // Return session metadata to contact flow
    return {
      sessionId,
      contactId,
      customerPhoneNumber,
      timestamp: new Date().toISOString(),
      status: 'initialized',
      transcriptionEnabled: 'true',
    };
  } catch (error) {
    console.error('Error handling call:', error);
    
    // Return error information to contact flow
    return {
      error: 'Failed to initialize call session',
      errorDetails: error instanceof Error ? error.message : 'Unknown error',
    };
  }
};

