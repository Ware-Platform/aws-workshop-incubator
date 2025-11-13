import { KinesisStreamEvent, KinesisStreamRecord } from 'aws-lambda';
import { TranscriptionEvent } from '@agentcore-service-desk/shared-types';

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

    // TODO: In future tasks, send transcription events to:
    // 1. Event Router Lambda (which forwards to Supervisor Agent)
    // 2. WebSocket API (for real-time UI updates)
    // 3. DynamoDB (for session storage)

    if (finalTranscriptions.length > 0) {
      console.log('Final transcriptions ready for processing:', finalTranscriptions);
    }
  } catch (error) {
    console.error('Error in transcription handler:', error);
    throw error;
  }
};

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
