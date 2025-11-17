/**
 * Insights Publisher Lambda Function
 * Receives agent responses and publishes insights to WebSocket connections
 * Implements message queuing for offline connections
 */

import { Handler } from 'aws-lambda';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand, PutCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import {
  InsightData,
  WebSocketMessage,
  SubAgentResponse,
  TicketInfo,
  KnowledgeArticle,
} from '@agentcore-service-desk/shared-types';
import { createLogger } from '../shared/structured-logger';

// Environment variables
const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME || '';
const WEBSOCKET_API_ENDPOINT = process.env.WEBSOCKET_API_ENDPOINT || '';

// Initialize AWS clients
const dynamoClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(dynamoClient);

// API Gateway Management API client (initialized per request with endpoint)
let apiGatewayClient: ApiGatewayManagementApiClient | null = null;

// Create logger instance
const logger = createLogger();

interface MessageQueueItem {
  queueId: string;
  sessionId: string;
  connectionId: string;
  message: WebSocketMessage;
  timestamp: string;
  attempts: number;
  ttl: number;
}

/**
 * Main handler for agent insights
 */
export const handler: Handler = async (event) => {
  const startTime = Date.now();
  logger.logInvocationStart(event);

  try {
    // Parse agent response
    const agentResponse = parseAgentResponse(event);

    if (!agentResponse) {
      logger.warn('No valid agent response found');
      return {
        statusCode: 400,
        body: JSON.stringify({ message: 'Invalid agent response' }),
      };
    }

    const requestLogger = logger.child({
      agentName: agentResponse.agentName,
      requestId: agentResponse.requestId,
    });

    // Format insight data
    const insight = formatInsight(agentResponse);

    if (!insight) {
      console.warn('Could not format insight from agent response');
      return {
        statusCode: 400,
        body: JSON.stringify({ message: 'Could not format insight' }),
      };
    }

    // Get session ID from agent response
    const sessionId = (agentResponse.metadata as any)?.sessionId || event.sessionId;

    if (!sessionId) {
      console.error('No session ID found in agent response');
      return {
        statusCode: 400,
        body: JSON.stringify({ message: 'Missing session ID' }),
      };
    }

    // Find WebSocket connection for this session
    const connectionId = await getConnectionIdForSession(sessionId);

    if (!connectionId) {
      console.warn('No active connection found for session', { sessionId });
      // Queue message for later delivery
      await queueMessage(sessionId, insight);
      return {
        statusCode: 202,
        body: JSON.stringify({ message: 'Message queued - no active connection' }),
      };
    }

    // Publish insight to WebSocket connection
    const success = await publishToConnection(connectionId, insight);

    if (success) {
      requestLogger.info('Successfully published insight', { sessionId, connectionId });
      const duration = Date.now() - startTime;
      logger.logInvocationEnd(duration, true);
      return {
        statusCode: 200,
        body: JSON.stringify({ message: 'Insight published' }),
      };
    } else {
      // Connection is stale, queue message
      await queueMessage(sessionId, insight);
      const duration = Date.now() - startTime;
      logger.logInvocationEnd(duration, true);
      return {
        statusCode: 202,
        body: JSON.stringify({ message: 'Message queued - connection unavailable' }),
      };
    }
  } catch (error) {
    requestLogger.error('Error publishing insight', error as Error);
    const duration = Date.now() - startTime;
    logger.logInvocationEnd(duration, false);
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to publish insight' }),
    };
  }
};

/**
 * Parse agent response from various event sources
 */
function parseAgentResponse(event: any): SubAgentResponse | null {
  // Direct invocation with agent response
  if (event.agentName && event.requestId) {
    return event as SubAgentResponse;
  }

  // EventBridge or SQS record
  if (event.Records && Array.isArray(event.Records) && event.Records.length > 0) {
    const record = event.Records[0];
    try {
      let eventData: any;

      if (record.eventSource === 'aws:sqs') {
        eventData = JSON.parse(record.body);
      } else if (record.EventSource === 'aws:sns') {
        eventData = JSON.parse(record.Sns.Message);
      } else {
        eventData = record.detail || record;
      }

      if (eventData.agentName && eventData.requestId) {
        return eventData as SubAgentResponse;
      }
    } catch (error) {
      console.error('Error parsing record', { error });
    }
  }

  // EventBridge detail
  if (event.detail && event.detail.agentName) {
    return event.detail as SubAgentResponse;
  }

  return null;
}

/**
 * Format agent response into insight data for Web App
 */
function formatInsight(agentResponse: SubAgentResponse): InsightData | null {
  if (!agentResponse.success || !agentResponse.data) {
    // Handle error case
    return {
      type: 'general',
      timestamp: agentResponse.timestamp,
      data: {
        message: `Error from ${agentResponse.agentName}: ${agentResponse.error?.message || 'Unknown error'}`,
        category: 'error',
        metadata: {
          agentName: agentResponse.agentName,
          errorCode: agentResponse.error?.code,
        },
      },
    };
  }

  // Determine insight type based on agent name
  const agentName = agentResponse.agentName.toLowerCase();

  if (agentName.includes('service') || agentName.includes('ticket')) {
    // Service Desk Agent response - ticket information
    return {
      type: 'ticket',
      timestamp: agentResponse.timestamp,
      data: agentResponse.data as TicketInfo,
    };
  } else if (agentName.includes('knowledge') || agentName.includes('kb')) {
    // Knowledgebase Agent response - knowledge article
    return {
      type: 'knowledge',
      timestamp: agentResponse.timestamp,
      data: agentResponse.data as KnowledgeArticle,
    };
  } else {
    // General insight
    return {
      type: 'general',
      timestamp: agentResponse.timestamp,
      data: {
        message: JSON.stringify(agentResponse.data),
        category: agentResponse.agentName,
        metadata: agentResponse.metadata,
      },
    };
  }
}

/**
 * Get WebSocket connection ID for a session
 */
async function getConnectionIdForSession(sessionId: string): Promise<string | null> {
  try {
    // Query connections table using GSI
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
 * Publish insight to WebSocket connection
 */
async function publishToConnection(connectionId: string, insight: InsightData): Promise<boolean> {
  try {
    // Initialize API Gateway client if not already done
    if (!apiGatewayClient) {
      apiGatewayClient = new ApiGatewayManagementApiClient({
        endpoint: WEBSOCKET_API_ENDPOINT,
      });
    }

    // Create WebSocket message
    const message: WebSocketMessage = {
      type: 'insight',
      data: insight,
    };

    // Send message to connection
    await apiGatewayClient.send(
      new PostToConnectionCommand({
        ConnectionId: connectionId,
        Data: Buffer.from(JSON.stringify(message)),
      })
    );

    console.log('Message sent to connection', { connectionId });
    return true;
  } catch (error: any) {
    console.error('Error posting to connection', { connectionId, error });

    // Check if connection is gone (410 status)
    if (error.statusCode === 410 || error.$metadata?.httpStatusCode === 410) {
      console.log('Connection is stale, marking as disconnected', { connectionId });
      // Note: Connection cleanup will be handled by disconnect handler
      return false;
    }

    // Other errors - consider connection unavailable
    return false;
  }
}

/**
 * Queue message for later delivery when connection is offline
 */
async function queueMessage(sessionId: string, insight: InsightData): Promise<void> {
  try {
    const queueId = `queue-${sessionId}-${Date.now()}`;
    const ttl = Math.floor(Date.now() / 1000) + 3600; // 1 hour TTL for queued messages

    const queueItem: MessageQueueItem = {
      queueId,
      sessionId,
      connectionId: 'queued',
      message: {
        type: 'insight',
        data: insight,
      },
      timestamp: new Date().toISOString(),
      attempts: 0,
      ttl,
    };

    await docClient.send(
      new PutCommand({
        TableName: CONNECTIONS_TABLE,
        Item: queueItem,
      })
    );

    console.log('Message queued for later delivery', { queueId, sessionId });
  } catch (error) {
    console.error('Error queuing message', { sessionId, error });
    throw error;
  }
}

/**
 * Process queued messages for a session (called when connection is re-established)
 * This function can be invoked separately when a new connection is established
 */
export async function processQueuedMessages(sessionId: string, connectionId: string): Promise<void> {
  try {
    console.log('Processing queued messages', { sessionId, connectionId });

    // Query for queued messages
    const result = await docClient.send(
      new QueryCommand({
        TableName: CONNECTIONS_TABLE,
        IndexName: 'sessionIdIndex',
        KeyConditionExpression: 'sessionId = :sessionId',
        FilterExpression: 'connectionId = :queued',
        ExpressionAttributeValues: {
          ':sessionId': sessionId,
          ':queued': 'queued',
        },
      })
    );

    if (!result.Items || result.Items.length === 0) {
      console.log('No queued messages found', { sessionId });
      return;
    }

    console.log('Found queued messages', { count: result.Items.length, sessionId });

    // Send each queued message
    for (const item of result.Items) {
      const queueItem = item as MessageQueueItem;
      const success = await publishToConnection(connectionId, queueItem.message.data as InsightData);

      if (success) {
        // Delete queued message after successful delivery
        // Note: Would need to implement delete logic here
        console.log('Queued message delivered', { queueId: queueItem.queueId });
      }
    }
  } catch (error) {
    console.error('Error processing queued messages', { sessionId, error });
  }
}
