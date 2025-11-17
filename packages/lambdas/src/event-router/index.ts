/**
 * Event Router Lambda Function
 * Routes transcription events from Amazon Transcribe to Supervisor Agent via AgentCore Runtime API
 * Implements event batching and error handling with retry logic
 */

import { Handler } from 'aws-lambda';
import { TranscriptionEvent } from '@agentcore-service-desk/shared-types';

// Environment variables
const AGENTCORE_RUNTIME_ENDPOINT = process.env.AGENTCORE_RUNTIME_ENDPOINT || '';
const SUPERVISOR_AGENT_ID = process.env.SUPERVISOR_AGENT_ID || '';
const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || '5', 10);
const MAX_RETRIES = parseInt(process.env.MAX_RETRIES || '3', 10);
const RETRY_DELAY_MS = parseInt(process.env.RETRY_DELAY_MS || '1000', 10);

interface TranscriptionEventBatch {
  sessionId: string;
  events: TranscriptionEvent[];
  timestamp: string;
}

interface AgentCoreRequest {
  agentId: string;
  sessionId: string;
  input: {
    type: 'transcription_batch';
    data: TranscriptionEventBatch;
  };
  metadata?: Record<string, any>;
}

interface AgentCoreResponse {
  requestId: string;
  agentId: string;
  sessionId: string;
  output: any;
  status: 'success' | 'error';
  error?: {
    code: string;
    message: string;
  };
}

// In-memory batch accumulator (for single invocation batching)
const eventBatches: Map<string, TranscriptionEvent[]> = new Map();

/**
 * Main handler for transcription events
 */
export const handler: Handler = async (event) => {
  console.log('Event Router Lambda invoked', { eventCount: Array.isArray(event.Records) ? event.Records.length : 1 });

  try {
    // Parse incoming events
    const transcriptionEvents = parseTranscriptionEvents(event);

    if (transcriptionEvents.length === 0) {
      console.warn('No valid transcription events found');
      return {
        statusCode: 200,
        body: JSON.stringify({ message: 'No events to process' }),
      };
    }

    // Group events by session ID
    const eventsBySession = groupEventsBySession(transcriptionEvents);

    // Process each session's events
    const results = await Promise.allSettled(
      Array.from(eventsBySession.entries()).map(([sessionId, events]) =>
        processSessionEvents(sessionId, events)
      )
    );

    // Log results
    const successful = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected').length;

    console.log('Event routing completed', { successful, failed, total: results.length });

    return {
      statusCode: 200,
      body: JSON.stringify({
        message: 'Events processed',
        successful,
        failed,
        total: results.length,
      }),
    };
  } catch (error) {
    console.error('Error processing events', { error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to process events' }),
    };
  }
};

/**
 * Parse transcription events from various event sources
 */
function parseTranscriptionEvents(event: any): TranscriptionEvent[] {
  const events: TranscriptionEvent[] = [];

  // Handle direct invocation with single event
  if (event.sessionId && event.text) {
    events.push(event as TranscriptionEvent);
    return events;
  }

  // Handle direct invocation with array of events
  if (Array.isArray(event) && event.length > 0 && event[0].sessionId) {
    return event as TranscriptionEvent[];
  }

  // Handle EventBridge or SQS records
  if (event.Records && Array.isArray(event.Records)) {
    for (const record of event.Records) {
      try {
        let eventData: any;

        // Parse based on record type
        if (record.eventSource === 'aws:sqs') {
          eventData = JSON.parse(record.body);
        } else if (record.EventSource === 'aws:sns') {
          eventData = JSON.parse(record.Sns.Message);
        } else {
          eventData = record.detail || record;
        }

        // Validate and add transcription event
        if (eventData.sessionId && eventData.text) {
          events.push(eventData as TranscriptionEvent);
        }
      } catch (error) {
        console.error('Error parsing record', { record, error });
      }
    }
  }

  // Handle EventBridge detail
  if (event.detail && event.detail.sessionId) {
    events.push(event.detail as TranscriptionEvent);
  }

  return events;
}

/**
 * Group events by session ID for batching
 */
function groupEventsBySession(events: TranscriptionEvent[]): Map<string, TranscriptionEvent[]> {
  const grouped = new Map<string, TranscriptionEvent[]>();

  for (const event of events) {
    const sessionEvents = grouped.get(event.sessionId) || [];
    sessionEvents.push(event);
    grouped.set(event.sessionId, sessionEvents);
  }

  return grouped;
}

/**
 * Process events for a specific session
 * Implements batching logic
 */
async function processSessionEvents(
  sessionId: string,
  events: TranscriptionEvent[]
): Promise<void> {
  console.log('Processing session events', { sessionId, eventCount: events.length });

  // Get existing batch for this session
  const existingBatch = eventBatches.get(sessionId) || [];
  const combinedEvents = [...existingBatch, ...events];

  // Check if we should send a batch
  if (combinedEvents.length >= BATCH_SIZE) {
    // Take events up to batch size
    const batchToSend = combinedEvents.slice(0, BATCH_SIZE);
    const remaining = combinedEvents.slice(BATCH_SIZE);

    // Update batch accumulator
    if (remaining.length > 0) {
      eventBatches.set(sessionId, remaining);
    } else {
      eventBatches.delete(sessionId);
    }

    // Send batch to Supervisor Agent
    await sendToSupervisorAgent(sessionId, batchToSend);
  } else {
    // Accumulate events for next batch
    eventBatches.set(sessionId, combinedEvents);

    // For partial transcriptions, send immediately without waiting for full batch
    const hasPartial = events.some((e) => e.isPartial === false);
    if (hasPartial) {
      await sendToSupervisorAgent(sessionId, combinedEvents);
      eventBatches.delete(sessionId);
    }
  }
}

/**
 * Send transcription events to Supervisor Agent via AgentCore Runtime API
 * Implements retry logic with exponential backoff
 */
async function sendToSupervisorAgent(
  sessionId: string,
  events: TranscriptionEvent[]
): Promise<void> {
  const batch: TranscriptionEventBatch = {
    sessionId,
    events,
    timestamp: new Date().toISOString(),
  };

  const request: AgentCoreRequest = {
    agentId: SUPERVISOR_AGENT_ID,
    sessionId,
    input: {
      type: 'transcription_batch',
      data: batch,
    },
    metadata: {
      eventCount: events.length,
      source: 'event-router',
    },
  };

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log('Sending batch to Supervisor Agent', {
        sessionId,
        eventCount: events.length,
        attempt,
      });

      const response = await invokeSupervisorAgent(request);

      if (response.status === 'success') {
        console.log('Successfully sent batch to Supervisor Agent', {
          sessionId,
          requestId: response.requestId,
        });
        return;
      } else {
        throw new Error(`Agent returned error: ${response.error?.message}`);
      }
    } catch (error) {
      lastError = error as Error;
      console.error('Error sending batch to Supervisor Agent', {
        sessionId,
        attempt,
        error,
      });

      // Wait before retrying (exponential backoff)
      if (attempt < MAX_RETRIES) {
        const delay = RETRY_DELAY_MS * Math.pow(2, attempt - 1);
        console.log('Retrying after delay', { delay, attempt });
        await sleep(delay);
      }
    }
  }

  // All retries failed
  throw new Error(
    `Failed to send batch to Supervisor Agent after ${MAX_RETRIES} attempts: ${lastError?.message}`
  );
}

/**
 * Invoke Supervisor Agent via Lambda (direct invocation)
 * In production with AgentCore Runtime, this would use Bedrock Agent Runtime API
 */
async function invokeSupervisorAgent(request: AgentCoreRequest): Promise<AgentCoreResponse> {
  if (!SUPERVISOR_AGENT_ID) {
    console.warn('SUPERVISOR_AGENT_ID not configured, using mock response');
    return {
      requestId: `mock-${Date.now()}`,
      agentId: request.agentId,
      sessionId: request.sessionId,
      output: { message: 'Mock response - Supervisor Agent not configured' },
      status: 'success',
    };
  }

  try {
    // For now, invoke Supervisor Agent Lambda directly
    // In production with AgentCore Runtime, this would use:
    // const client = new BedrockAgentRuntimeClient({});
    // const command = new InvokeAgentCommand({
    //   agentId: request.agentId,
    //   sessionId: request.sessionId,
    //   inputText: JSON.stringify(request.input),
    // });
    // const response = await client.send(command);

    const lambdaClient = new (await import('@aws-sdk/client-lambda')).LambdaClient({});
    const command = new (await import('@aws-sdk/client-lambda')).InvokeCommand({
      FunctionName: SUPERVISOR_AGENT_ID,
      InvocationType: 'RequestResponse', // Synchronous invocation
      Payload: Buffer.from(JSON.stringify({
        action: 'process_transcription_batch',
        sessionId: request.sessionId,
        events: request.input.data.events,
        metadata: request.metadata,
      })),
    });

    const response = await lambdaClient.send(command);

    if (response.FunctionError) {
      throw new Error(`Supervisor Agent error: ${response.FunctionError}`);
    }

    const payload = response.Payload
      ? JSON.parse(Buffer.from(response.Payload).toString())
      : {};

    return {
      requestId: payload.requestId || `req-${Date.now()}`,
      agentId: request.agentId,
      sessionId: request.sessionId,
      output: payload.output || payload,
      status: payload.success !== false ? 'success' : 'error',
      error: payload.error,
    };
  } catch (error) {
    console.error('Error invoking Supervisor Agent', { error });
    throw error;
  }
}

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
