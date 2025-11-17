import { ConnectContactFlowEvent, ConnectContactFlowResult } from 'aws-lambda';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { CallSession } from '@agentcore-service-desk/shared-types';

// Environment variables
const SESSION_MANAGER_FUNCTION_NAME = process.env.SESSION_MANAGER_FUNCTION_NAME || '';
const WEBSOCKET_API_ENDPOINT = process.env.WEBSOCKET_API_ENDPOINT || '';

// Initialize AWS clients
const lambdaClient = new LambdaClient({});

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
    const attributes = event.Details.ContactData.Attributes || {};

    // Generate session ID
    const sessionId = `session-${contactId}-${Date.now()}`;

    // Extract operator ID from attributes (set by Connect routing)
    const operatorId = attributes.operatorId || attributes.agentId || 'unknown';

    console.log('Call details:', {
      sessionId,
      contactId,
      customerPhoneNumber,
      systemPhoneNumber,
      initialContactId,
      instanceArn,
      operatorId,
    });

    // Initialize session via Session Manager Lambda
    try {
      await initializeSession(sessionId, contactId, customerPhoneNumber, operatorId);
      console.log('Session initialized successfully', { sessionId });
    } catch (error) {
      console.error('Failed to initialize session', { sessionId, error });
      // Continue anyway - session can be created later if needed
    }

    // Return session metadata to contact flow
    // These attributes will be available in the contact flow and passed to Transcribe
    return {
      sessionId,
      contactId,
      customerPhoneNumber,
      operatorId,
      timestamp: new Date().toISOString(),
      status: 'initialized',
      transcriptionEnabled: 'true',
      // Pass session metadata for Transcribe streaming
      transcribeSessionId: sessionId,
      transcribeMetadata: JSON.stringify({
        sessionId,
        contactId,
        customerPhoneNumber,
        operatorId,
      }),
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

/**
 * Initialize session via Session Manager Lambda
 */
async function initializeSession(
  sessionId: string,
  contactId: string,
  customerPhoneNumber: string,
  operatorId: string
): Promise<void> {
  if (!SESSION_MANAGER_FUNCTION_NAME) {
    console.warn('SESSION_MANAGER_FUNCTION_NAME not configured, skipping session initialization');
    return;
  }

  const sessionEvent = {
    action: 'start',
    sessionId,
    connectionId: 'pending', // Will be updated when WebSocket connects
    metadata: {
      contactId,
      clientPhoneNumber: customerPhoneNumber,
      operatorId,
    },
  };

  const command = new InvokeCommand({
    FunctionName: SESSION_MANAGER_FUNCTION_NAME,
    InvocationType: 'Event', // Async invocation
    Payload: Buffer.from(JSON.stringify(sessionEvent)),
  });

  await lambdaClient.send(command);
  console.log('Session initialization invoked', { sessionId });
}

