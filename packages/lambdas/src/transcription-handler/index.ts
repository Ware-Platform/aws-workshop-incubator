import { KinesisStreamEvent, KinesisStreamRecord } from 'aws-lambda';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { TranscriptionEvent, WebSocketMessage } from '@agentcore-service-desk/shared-types';

// Environment variables
const EVENT_ROUTER_FUNCTION_NAME = process.env.EVENT_ROUTER_FUNCTION_NAME || '';
const WEBSOCKET_API_ENDPOINT = process.env.WEBSOCKET_API_ENDPOINT || '';
const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME || '';

// Initialize AWS clients
const lambdaClient = new LambdaClient({});
const dynamoClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(dynamoClient);
let apiGatewayClient: ApiGatewayManagementApiClient | null = null;

/**
 * Lambda function to process real-time transcription events from Amazon Transcribe
 * Receives events via Kinesis Data Stream and formats them for downstream processing
 */
export const handler = async (event: KinesisStreamEvent): Promise<void> => {
  console.log('Transcription Handler invoked with', event.Records.length, 'records');

  try {
    // Process each Kinesis record
    const transcriptionEvents: TranscriptionEvent[] = [];

    for (const record of event.Records) {
      try {
        const transcriptionEvent = processKinesisRecord(record);
        if (transcriptionEvent) {
          transcriptionEvents.push(transcriptionEvent);
        }
      } catch (error) {
        console.error('Error processing record:', error);
        // Continue processing other records
      }
    }

    // Filter out partial transcriptions for final processing
    const finalTranscriptions = transcriptionEvents.filter((event) => !event.isPartial);

    console.log('Processed transcriptions:', {
      total: transcriptionEvents.length,
      final: finalTranscriptions.length,
      partial: transcriptionEvents.length - finalTranscriptions.length,
    });

    // Send all transcription events (including partial) to WebSocket for real-time UI updates
    if (transcriptionEvents.length > 0) {
      await Promise.allSettled(
        transcriptionEvents.map((event) => sendToWebSocket(event))
      );
    }

    // Send final transcriptions to Event Router Lambda (which forwards to Supervisor Agent)
    if (finalTranscriptions.length > 0) {
      await sendToEventRouter(finalTranscriptions);
      console.log('Sent final transcriptions to Event Router', {
        count: finalTranscriptions.length,
      });
    }
  } catch (error) {
    console.error('Error in transcription handler:', error);
    throw error;
  }
};

/**
 * Send transcription events to Event Router Lambda
 */
async function sendToEventRouter(events: TranscriptionEvent[]): Promise<void> {
  if (!EVENT_ROUTER_FUNCTION_NAME) {
    console.warn('EVENT_ROUTER_FUNCTION_NAME not configured, skipping Event Router invocation');
    return;
  }

  try {
    const command = new InvokeCommand({
      FunctionName: EVENT_ROUTER_FUNCTION_NAME,
      InvocationType: 'Event', // Async invocation
      Payload: Buffer.from(JSON.stringify(events)),
    });

    await lambdaClient.send(command);
    console.log('Invoked Event Router Lambda', { eventCount: events.length });
  } catch (error) {
    console.error('Failed to invoke Event Router Lambda', { error });
    throw error;
  }
}

/**
 * Send transcription event to WebSocket for real-time UI updates
 */
async function sendToWebSocket(event: TranscriptionEvent): Promise<void> {
  if (!WEBSOCKET_API_ENDPOINT || !CONNECTIONS_TABLE) {
    console.warn('WebSocket not configured, skipping WebSocket send');
    return;
  }

  try {
    // Get connection ID for this session
    const connectionId = await getConnectionIdForSession(event.sessionId);

    if (!connectionId) {
      console.debug('No active connection for session', { sessionId: event.sessionId });
      return;
    }

    // Initialize API Gateway client if needed
    if (!apiGatewayClient) {
      apiGatewayClient = new ApiGatewayManagementApiClient({
        endpoint: WEBSOCKET_API_ENDPOINT,
      });
    }

    // Create WebSocket message
    const message: WebSocketMessage = {
      type: 'transcription',
      data: event,
    };

    // Send to connection
    await apiGatewayClient.send(
      new PostToConnectionCommand({
        ConnectionId: connectionId,
        Data: Buffer.from(JSON.stringify(message)),
      })
    );

    console.debug('Sent transcription to WebSocket', {
      sessionId: event.sessionId,
      connectionId,
    });
  } catch (error: any) {
    // Log but don't throw - WebSocket delivery is best-effort
    if (error.statusCode === 410 || error.$metadata?.httpStatusCode === 410) {
      console.debug('Connection is stale', { sessionId: event.sessionId });
    } else {
      console.error('Failed to send to WebSocket', { error });
    }
  }
}

/**
 * Get WebSocket connection ID for a session
 */
async function getConnectionIdForSession(sessionId: string): Promise<string | null> {
  try {
    const result = await docClient.send(
      new QueryCommand({
        TableName: CONNECTIONS_TABLE,
        IndexName: 'sessionIdIndex',
        KeyConditionExpression: 'sessionId = :sessionId',
        FilterExpression: '#status = :status',
        ExpressionAttributeNames: {
          '#status': 'status',
        },
        ExpressionAttributeValues: {
          ':sessionId': sessionId,
          ':status': 'connected',
        },
      })
    );

    if (result.Items && result.Items.length > 0) {
      return result.Items[0].connectionId as string;
    }

    return null;
  } catch (error) {
    console.error('Error querying connection for session', { sessionId, error });
    return null;
  }
}

/**
 * Process a single Kinesis record containing Transcribe output
 */
function processKinesisRecord(record: KinesisStreamRecord): TranscriptionEvent | null {
  try {
    // Decode the Kinesis data
    const payload = Buffer.from(record.kinesis.data, 'base64').toString('utf-8');
    const transcribeOutput = JSON.parse(payload);

    // Parse Transcribe Call Analytics output format
    return parseTranscribeOutput(transcribeOutput);
  } catch (error) {
    console.error('Error parsing Kinesis record:', error);
    return null;
  }
}

/**
 * Parse Amazon Transcribe output and convert to TranscriptionEvent format
 */
function parseTranscribeOutput(transcribeOutput: any): TranscriptionEvent | null {
  try {
    // Handle Transcribe Call Analytics streaming format
    if (transcribeOutput.Transcript) {
      const transcript = transcribeOutput.Transcript;
      const results = transcript.Results || [];

      if (results.length === 0) {
        return null;
      }

      // Get the first result (most recent)
      const result = results[0];
      const alternatives = result.Alternatives || [];

      if (alternatives.length === 0) {
        return null;
      }

      const alternative = alternatives[0];
      const items = alternative.Items || [];

      if (items.length === 0) {
        return null;
      }

      // Extract text from items
      const text = alternative.Transcript || '';
      const isPartial = result.IsPartial || false;

      // Determine speaker (CLIENT or OPERATOR)
      // In Call Analytics, ParticipantRole is either 'CUSTOMER' or 'AGENT'
      const participantRole = result.ParticipantRole || 'CUSTOMER';
      const speaker = participantRole === 'CUSTOMER' ? 'CLIENT' : 'OPERATOR';

      // Calculate average confidence
      const confidence = calculateAverageConfidence(items);

      // Extract sentiment if available
      const sentiment = extractSentiment(result);

      // Get session ID from metadata
      const sessionId = transcribeOutput.SessionId || transcribeOutput.CallId || 'unknown';

      // Create TranscriptionEvent
      const transcriptionEvent: TranscriptionEvent = {
        sessionId,
        timestamp: Date.now(),
        speaker,
        text,
        isPartial,
        confidence,
        sentiment,
      };

      return transcriptionEvent;
    }

    // Handle standard streaming transcription format
    if (transcribeOutput.results) {
      const results = transcribeOutput.results;
      
      if (!results.transcripts || results.transcripts.length === 0) {
        return null;
      }

      const transcript = results.transcripts[0].transcript || '';
      const isPartial = results.is_partial || false;

      // For standard streaming, we need to infer speaker from channel
      // Channel 0 = Customer, Channel 1 = Agent
      const channelId = transcribeOutput.channel_id || '0';
      const speaker = channelId === '0' ? 'CLIENT' : 'OPERATOR';

      // Calculate confidence from items
      const items = results.items || [];
      const confidence = calculateAverageConfidence(items);

      // Extract sentiment if available
      const sentiment = results.sentiment;

      const sessionId = transcribeOutput.job_name || transcribeOutput.session_id || 'unknown';

      const transcriptionEvent: TranscriptionEvent = {
        sessionId,
        timestamp: Date.now(),
        speaker,
        text: transcript,
        isPartial,
        confidence,
        sentiment: sentiment ? mapSentiment(sentiment) : undefined,
      };

      return transcriptionEvent;
    }

    console.warn('Unknown Transcribe output format:', transcribeOutput);
    return null;
  } catch (error) {
    console.error('Error parsing Transcribe output:', error);
    return null;
  }
}

/**
 * Calculate average confidence score from transcription items
 */
function calculateAverageConfidence(items: any[]): number {
  if (!items || items.length === 0) {
    return 0;
  }

  const confidenceScores = items
    .filter((item) => item.Confidence !== undefined || item.confidence !== undefined)
    .map((item) => parseFloat(item.Confidence || item.confidence || '0'));

  if (confidenceScores.length === 0) {
    return 0;
  }

  const sum = confidenceScores.reduce((acc, score) => acc + score, 0);
  return sum / confidenceScores.length;
}

/**
 * Extract sentiment from Transcribe result
 */
function extractSentiment(result: any): 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | undefined {
  if (result.Sentiment) {
    return mapSentiment(result.Sentiment);
  }

  if (result.SentimentScore) {
    // Determine sentiment from scores
    const scores = result.SentimentScore;
    const positive = scores.Positive || 0;
    const negative = scores.Negative || 0;
    const neutral = scores.Neutral || 0;

    const max = Math.max(positive, negative, neutral);
    if (max === positive) return 'POSITIVE';
    if (max === negative) return 'NEGATIVE';
    return 'NEUTRAL';
  }

  return undefined;
}

/**
 * Map Transcribe sentiment values to our format
 */
function mapSentiment(sentiment: string): 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' {
  const normalized = sentiment.toUpperCase();
  if (normalized === 'POSITIVE') return 'POSITIVE';
  if (normalized === 'NEGATIVE') return 'NEGATIVE';
  return 'NEUTRAL';
}

/**
 * Format TranscriptionEvent for display or storage
 */
export function formatTranscriptionEvent(event: TranscriptionEvent): string {
  const timestamp = new Date(event.timestamp).toISOString();
  const speaker = event.speaker === 'CLIENT' ? 'Client' : 'Operator';
  const confidence = (event.confidence * 100).toFixed(1);
  const partial = event.isPartial ? ' (partial)' : '';
  const sentiment = event.sentiment ? ` [${event.sentiment}]` : '';

  return `[${timestamp}] ${speaker}${sentiment} (${confidence}% confidence)${partial}: ${event.text}`;
}

/**
 * Batch transcription events by session for efficient processing
 */
export function batchTranscriptionsBySession(
  events: TranscriptionEvent[]
): Map<string, TranscriptionEvent[]> {
  const batches = new Map<string, TranscriptionEvent[]>();

  for (const event of events) {
    const sessionEvents = batches.get(event.sessionId) || [];
    sessionEvents.push(event);
    batches.set(event.sessionId, sessionEvents);
  }

  return batches;
}

/**
 * Filter transcription events by speaker
 */
export function filterBySpeaker(
  events: TranscriptionEvent[],
  speaker: 'CLIENT' | 'OPERATOR'
): TranscriptionEvent[] {
  return events.filter((event) => event.speaker === speaker);
}

/**
 * Get only final (non-partial) transcriptions
 */
export function getFinalTranscriptions(events: TranscriptionEvent[]): TranscriptionEvent[] {
  return events.filter((event) => !event.isPartial);
}

/**
 * Merge consecutive partial transcriptions into final text
 */
export function mergePartialTranscriptions(events: TranscriptionEvent[]): TranscriptionEvent[] {
  const merged: TranscriptionEvent[] = [];
  let currentPartial: TranscriptionEvent | null = null;

  for (const event of events) {
    if (event.isPartial) {
      // Update current partial
      currentPartial = event;
    } else {
      // Final transcription - add it
      merged.push(event);
      currentPartial = null;
    }
  }

  return merged;
}
