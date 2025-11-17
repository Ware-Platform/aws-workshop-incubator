import {
  APIGatewayProxyWebsocketHandlerV2,
  APIGatewayProxyWebsocketEventV2,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  DeleteCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { CallSession } from '@agentcore-service-desk/shared-types';
import { createLogger } from '../shared/structured-logger';

const dynamoClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(dynamoClient);

const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME || '';
const TTL_HOURS = 24; // Connection records expire after 24 hours

// Create logger instance
const logger = createLogger();

interface ConnectionRecord {
  connectionId: string;
  sessionId?: string;
  operatorId?: string;
  connectedAt: string;
  ttl: number;
  status: 'connected' | 'disconnected';
}

interface SessionRecord {
  sessionId: string;
  connectionId: string;
  callSession: CallSession;
  createdAt: string;
  updatedAt: string;
  ttl: number;
}

/**
 * Handler for WebSocket $connect route
 * Stores connection information in DynamoDB
 */
export const connectHandler: APIGatewayProxyWebsocketHandlerV2 = async (
  event: APIGatewayProxyWebsocketEventV2
): Promise<APIGatewayProxyResultV2> => {
  const connectionId = event.requestContext.connectionId;
  const connectedAt = new Date().toISOString();
  const ttl = Math.floor(Date.now() / 1000) + TTL_HOURS * 3600;

  // Extract session ID from query parameters if provided
  const sessionId = (event as any).queryStringParameters?.sessionId;

  const requestLogger = logger.child({ connectionId, sessionId });
  requestLogger.info('WebSocket connection request', { connectedAt });

  try {
    // Store connection record
    const connectionRecord: ConnectionRecord = {
      connectionId,
      connectedAt,
      ttl,
      status: 'connected',
      ...(sessionId && { sessionId }),
    };

    const startTime = Date.now();
    await docClient.send(
      new PutCommand({
        TableName: CONNECTIONS_TABLE,
        Item: connectionRecord,
      })
    );
    const duration = Date.now() - startTime;

    requestLogger.logDatabaseOperation('PutItem', CONNECTIONS_TABLE, duration, true);
    requestLogger.info('Connection stored successfully');

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Connected', connectionId }),
    };
  } catch (error) {
    requestLogger.error('Error storing connection', error as Error);
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to connect' }),
    };
  }
};

/**
 * Handler for WebSocket $disconnect route
 * Removes connection information from DynamoDB
 */
export const disconnectHandler: APIGatewayProxyWebsocketHandlerV2 = async (
  event: APIGatewayProxyWebsocketEventV2
): Promise<APIGatewayProxyResultV2> => {
  const connectionId = event.requestContext.connectionId;

  console.log('WebSocket disconnection request', { connectionId });

  try {
    // Get connection record to check if it has an associated session
    const getResult = await docClient.send(
      new GetCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
      })
    );

    if (getResult.Item?.sessionId) {
      console.log('Connection has active session', {
        connectionId,
        sessionId: getResult.Item.sessionId,
      });
      // Note: Session cleanup will be handled by session end event
    }

    // Mark connection as disconnected (don't delete for audit trail)
    await docClient.send(
      new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'SET #status = :status, updatedAt = :updatedAt',
        ExpressionAttributeNames: {
          '#status': 'status',
        },
        ExpressionAttributeValues: {
          ':status': 'disconnected',
          ':updatedAt': new Date().toISOString(),
        },
      })
    );

    console.log('Connection marked as disconnected', { connectionId });

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Disconnected' }),
    };
  } catch (error) {
    console.error('Error handling disconnection', { connectionId, error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to disconnect' }),
    };
  }
};

/**
 * Handler for session management operations
 * Handles session start, end, and query operations
 */
export const sessionHandler = async (event: any): Promise<any> => {
  console.log('Session management event', { event });

  const action = event.action || event.detail?.action;
  const sessionId = event.sessionId || event.detail?.sessionId;

  try {
    switch (action) {
      case 'start':
        return await handleSessionStart(event);
      case 'end':
        return await handleSessionEnd(sessionId);
      case 'get':
        return await handleSessionGet(sessionId);
      default:
        console.error('Unknown action', { action });
        return {
          statusCode: 400,
          body: JSON.stringify({ message: 'Unknown action' }),
        };
    }
  } catch (error) {
    console.error('Error handling session event', { action, sessionId, error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Internal server error' }),
    };
  }
};

/**
 * Handle session start event
 * Creates a new session record and associates it with a WebSocket connection
 */
async function handleSessionStart(event: any): Promise<any> {
  const { sessionId, connectionId, metadata } = event;

  if (!sessionId || !connectionId) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: 'Missing required fields: sessionId, connectionId' }),
    };
  }

  const now = new Date().toISOString();
  const ttl = Math.floor(Date.now() / 1000) + 90 * 24 * 3600; // 90 days retention

  // Create call session object
  const callSession: CallSession = {
    sessionId,
    contactId: metadata?.contactId || sessionId,
    clientPhoneNumber: metadata?.clientPhoneNumber || 'unknown',
    operatorId: metadata?.operatorId || 'unknown',
    startTime: now,
    status: 'active',
    agentCoreMemoryId: `memory-${sessionId}`,
    transcriptionEvents: [],
    insights: [],
  };

  // Update connection record with session ID
  await docClient.send(
    new UpdateCommand({
      TableName: CONNECTIONS_TABLE,
      Key: { connectionId },
      UpdateExpression: 'SET sessionId = :sessionId, operatorId = :operatorId, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':sessionId': sessionId,
        ':operatorId': callSession.operatorId,
        ':updatedAt': now,
      },
    })
  );

  // Create session record
  const sessionRecord: SessionRecord = {
    sessionId,
    connectionId,
    callSession,
    createdAt: now,
    updatedAt: now,
    ttl,
  };

  await docClient.send(
    new PutCommand({
      TableName: CONNECTIONS_TABLE,
      Item: sessionRecord,
    })
  );

  console.log('Session started successfully', { sessionId, connectionId });

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: 'Session started',
      sessionId,
      callSession,
    }),
  };
}

/**
 * Handle session end event
 * Marks the session as ended and performs cleanup
 */
async function handleSessionEnd(sessionId: string): Promise<any> {
  if (!sessionId) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: 'Missing sessionId' }),
    };
  }

  const now = new Date().toISOString();

  // Query for session record using GSI
  const queryResult = await docClient.send(
    new QueryCommand({
      TableName: CONNECTIONS_TABLE,
      IndexName: 'sessionIdIndex',
      KeyConditionExpression: 'sessionId = :sessionId',
      ExpressionAttributeValues: {
        ':sessionId': sessionId,
      },
    })
  );

  if (!queryResult.Items || queryResult.Items.length === 0) {
    console.warn('Session not found', { sessionId });
    return {
      statusCode: 404,
      body: JSON.stringify({ message: 'Session not found' }),
    };
  }

  const sessionRecord = queryResult.Items[0] as SessionRecord;

  // Update session status to ended
  if (sessionRecord.callSession) {
    sessionRecord.callSession.status = 'ended';
    sessionRecord.callSession.endTime = now;
    sessionRecord.updatedAt = now;

    await docClient.send(
      new PutCommand({
        TableName: CONNECTIONS_TABLE,
        Item: sessionRecord,
      })
    );
  }

  console.log('Session ended successfully', { sessionId });

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: 'Session ended',
      sessionId,
      endTime: now,
    }),
  };
}

/**
 * Handle session get event
 * Retrieves session information
 */
async function handleSessionGet(sessionId: string): Promise<any> {
  if (!sessionId) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: 'Missing sessionId' }),
    };
  }

  // Query for session record using GSI
  const queryResult = await docClient.send(
    new QueryCommand({
      TableName: CONNECTIONS_TABLE,
      IndexName: 'sessionIdIndex',
      KeyConditionExpression: 'sessionId = :sessionId',
      ExpressionAttributeValues: {
        ':sessionId': sessionId,
      },
    })
  );

  if (!queryResult.Items || queryResult.Items.length === 0) {
    return {
      statusCode: 404,
      body: JSON.stringify({ message: 'Session not found' }),
    };
  }

  const sessionRecord = queryResult.Items[0] as SessionRecord;

  return {
    statusCode: 200,
    body: JSON.stringify({
      sessionId,
      callSession: sessionRecord.callSession,
    }),
  };
}

/**
 * Handler for WebSocket $default route
 * Handles messages from the Web App (e.g., session association)
 */
export const defaultHandler: APIGatewayProxyWebsocketHandlerV2 = async (
  event: APIGatewayProxyWebsocketEventV2
): Promise<APIGatewayProxyResultV2> => {
  const connectionId = event.requestContext.connectionId;

  console.log('WebSocket message received', { connectionId });

  try {
    // Parse message body
    const body = event.body ? JSON.parse(event.body) : {};
    const action = body.action || body.type;

    console.log('Message action', { action, connectionId });

    switch (action) {
      case 'associate_session':
        return await handleSessionAssociation(connectionId, body.sessionId);
      case 'ping':
        return {
          statusCode: 200,
          body: JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }),
        };
      default:
        console.warn('Unknown message action', { action, connectionId });
        return {
          statusCode: 400,
          body: JSON.stringify({ message: 'Unknown action' }),
        };
    }
  } catch (error) {
    console.error('Error handling message', { connectionId, error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to process message' }),
    };
  }
};

/**
 * Handle session association request from Web App
 */
async function handleSessionAssociation(
  connectionId: string,
  sessionId: string
): Promise<APIGatewayProxyResultV2> {
  if (!sessionId) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: 'Missing sessionId' }),
    };
  }

  try {
    // Update connection record with session ID
    await docClient.send(
      new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'SET sessionId = :sessionId, updatedAt = :updatedAt',
        ExpressionAttributeValues: {
          ':sessionId': sessionId,
          ':updatedAt': new Date().toISOString(),
        },
      })
    );

    console.log('Session associated with connection', { connectionId, sessionId });

    // Process any queued messages for this session
    // (This would be implemented in the Insights Publisher)

    return {
      statusCode: 200,
      body: JSON.stringify({
        message: 'Session associated',
        sessionId,
        connectionId,
      }),
    };
  } catch (error) {
    console.error('Error associating session', { connectionId, sessionId, error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: 'Failed to associate session' }),
    };
  }
}

// Export handlers
export const handler = sessionHandler;
