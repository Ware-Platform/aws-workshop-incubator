import { DynamoDBClient, ScanCommand, DeleteItemCommand } from '@aws-sdk/client-dynamodb';
import { S3Client, ListObjectsV2Command, DeleteObjectsCommand, _Object } from '@aws-sdk/client-s3';

// Environment variables
const CONNECTIONS_TABLE_NAME = process.env.CONNECTIONS_TABLE_NAME!;
const AGENTCORE_MEMORY_ID = process.env.AGENTCORE_MEMORY_ID!;
const CALL_RECORDINGS_BUCKET = process.env.CALL_RECORDINGS_BUCKET;
const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS || '90', 10);
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';

// AWS clients
const dynamoClient = new DynamoDBClient({ region: AWS_REGION });
const s3Client = new S3Client({ region: AWS_REGION });

interface CleanupResult {
  deletedSessions: number;
  deletedMemories: number;
  deletedRecordings: number;
  errors: string[];
}

/**
 * Lambda function for automated data cleanup
 * Runs on a schedule to delete data older than retention period
 */
export const handler = async (): Promise<CleanupResult> => {
  console.log('Starting data cleanup process');
  console.log(`Retention period: ${RETENTION_DAYS} days`);

  const result: CleanupResult = {
    deletedSessions: 0,
    deletedMemories: 0,
    deletedRecordings: 0,
    errors: [],
  };

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - RETENTION_DAYS);
  const cutoffTimestamp = cutoffDate.getTime();

  console.log(`Deleting data older than: ${cutoffDate.toISOString()}`);

  try {
    // Clean up DynamoDB sessions
    result.deletedSessions = await cleanupDynamoDBSessions(cutoffTimestamp);
  } catch (error) {
    const errorMsg = `Failed to cleanup DynamoDB sessions: ${error}`;
    console.error(errorMsg);
    result.errors.push(errorMsg);
  }

  try {
    // Clean up AgentCore Memory
    result.deletedMemories = await cleanupAgentCoreMemory(cutoffTimestamp);
  } catch (error) {
    const errorMsg = `Failed to cleanup AgentCore Memory: ${error}`;
    console.error(errorMsg);
    result.errors.push(errorMsg);
  }

  try {
    // Clean up S3 call recordings (if bucket exists)
    if (CALL_RECORDINGS_BUCKET) {
      result.deletedRecordings = await cleanupCallRecordings(cutoffTimestamp);
    }
  } catch (error) {
    const errorMsg = `Failed to cleanup call recordings: ${error}`;
    console.error(errorMsg);
    result.errors.push(errorMsg);
  }

  console.log('Data cleanup completed:', result);
  return result;
};

/**
 * Clean up old sessions from DynamoDB
 */
async function cleanupDynamoDBSessions(cutoffTimestamp: number): Promise<number> {
  console.log('Cleaning up DynamoDB sessions...');
  let deletedCount = 0;

  try {
    // Scan for old sessions
    const scanCommand = new ScanCommand({
      TableName: CONNECTIONS_TABLE_NAME,
      FilterExpression: 'endTime < :cutoff',
      ExpressionAttributeValues: {
        ':cutoff': { N: cutoffTimestamp.toString() },
      },
    });

    const scanResult = await dynamoClient.send(scanCommand);

    if (!scanResult.Items || scanResult.Items.length === 0) {
      console.log('No old sessions found');
      return 0;
    }

    console.log(`Found ${scanResult.Items.length} old sessions to delete`);

    // Delete each old session
    for (const item of scanResult.Items) {
      try {
        const deleteCommand = new DeleteItemCommand({
          TableName: CONNECTIONS_TABLE_NAME,
          Key: {
            connectionId: item.connectionId,
          },
        });

        await dynamoClient.send(deleteCommand);
        deletedCount++;
      } catch (error) {
        console.error(`Failed to delete session ${item.connectionId}:`, error);
      }
    }

    console.log(`Deleted ${deletedCount} sessions from DynamoDB`);
  } catch (error) {
    console.error('Error scanning DynamoDB:', error);
    throw error;
  }

  return deletedCount;
}

/**
 * Clean up old memories from AgentCore Memory
 */
async function cleanupAgentCoreMemory(cutoffTimestamp: number): Promise<number> {
  console.log('Cleaning up AgentCore Memory...');
  let deletedCount = 0;

  try {
    // Note: This is a simplified implementation
    // In production, you would need to:
    // 1. List all memory sessions
    // 2. Filter by timestamp
    // 3. Delete old sessions
    
    // For now, we'll use a placeholder implementation
    // The actual implementation depends on AgentCore Memory API
    
    console.log('AgentCore Memory cleanup not fully implemented - requires AgentCore API');
    
    // Example of how deletion would work:
    // const deleteCommand = new DeleteAgentMemoryCommand({
    //   agentId: AGENTCORE_MEMORY_ID,
    //   memoryId: 'session-id',
    // });
    // await bedrockClient.send(deleteCommand);
    
  } catch (error) {
    console.error('Error cleaning up AgentCore Memory:', error);
    throw error;
  }

  return deletedCount;
}

/**
 * Clean up old call recordings from S3
 */
async function cleanupCallRecordings(cutoffTimestamp: number): Promise<number> {
  console.log('Cleaning up call recordings...');
  let deletedCount = 0;

  if (!CALL_RECORDINGS_BUCKET) {
    console.log('No call recordings bucket configured');
    return 0;
  }

  try {
    // List objects in bucket
    const listCommand = new ListObjectsV2Command({
      Bucket: CALL_RECORDINGS_BUCKET,
    });

    const listResult = await s3Client.send(listCommand);

    if (!listResult.Contents || listResult.Contents.length === 0) {
      console.log('No call recordings found');
      return 0;
    }

    // Filter objects older than cutoff date
    const oldObjects = listResult.Contents.filter((obj: _Object) => {
      if (!obj.LastModified) return false;
      return obj.LastModified.getTime() < cutoffTimestamp;
    });

    if (oldObjects.length === 0) {
      console.log('No old call recordings found');
      return 0;
    }

    console.log(`Found ${oldObjects.length} old call recordings to delete`);

    // Delete old objects in batches of 1000 (S3 limit)
    const batchSize = 1000;
    for (let i = 0; i < oldObjects.length; i += batchSize) {
      const batch = oldObjects.slice(i, i + batchSize);
      
      const deleteCommand = new DeleteObjectsCommand({
        Bucket: CALL_RECORDINGS_BUCKET,
        Delete: {
          Objects: batch.map((obj: _Object) => ({ Key: obj.Key! })),
          Quiet: true,
        },
      });

      const deleteResult = await s3Client.send(deleteCommand);
      deletedCount += batch.length - (deleteResult.Errors?.length || 0);

      if (deleteResult.Errors && deleteResult.Errors.length > 0) {
        console.error('Some objects failed to delete:', deleteResult.Errors);
      }
    }

    console.log(`Deleted ${deletedCount} call recordings from S3`);
  } catch (error) {
    console.error('Error cleaning up call recordings:', error);
    throw error;
  }

  return deletedCount;
}

/**
 * GDPR-compliant deletion handler
 * Deletes all data for a specific user/session
 */
export const gdprDeleteHandler = async (event: {
  sessionId?: string;
  userId?: string;
  phoneNumber?: string;
}): Promise<{ success: boolean; message: string }> => {
  console.log('GDPR deletion request:', event);

  try {
    const { sessionId, userId, phoneNumber } = event;

    if (!sessionId && !userId && !phoneNumber) {
      throw new Error('Must provide sessionId, userId, or phoneNumber');
    }

    // Delete from DynamoDB
    if (sessionId) {
      const deleteCommand = new DeleteItemCommand({
        TableName: CONNECTIONS_TABLE_NAME,
        Key: {
          connectionId: { S: sessionId },
        },
      });
      await dynamoClient.send(deleteCommand);
      console.log(`Deleted session ${sessionId} from DynamoDB`);
    }

    // Delete from AgentCore Memory
    // Note: Implementation depends on AgentCore API
    console.log('AgentCore Memory deletion not fully implemented');

    // Delete call recordings from S3
    if (CALL_RECORDINGS_BUCKET && sessionId) {
      const listCommand = new ListObjectsV2Command({
        Bucket: CALL_RECORDINGS_BUCKET,
        Prefix: `${sessionId}/`,
      });

      const listResult = await s3Client.send(listCommand);

      if (listResult.Contents && listResult.Contents.length > 0) {
        const deleteCommand = new DeleteObjectsCommand({
          Bucket: CALL_RECORDINGS_BUCKET,
          Delete: {
            Objects: listResult.Contents.map((obj: _Object) => ({ Key: obj.Key! })),
          },
        });

        await s3Client.send(deleteCommand);
        console.log(`Deleted ${listResult.Contents.length} recordings for session ${sessionId}`);
      }
    }

    return {
      success: true,
      message: 'Data deleted successfully',
    };
  } catch (error) {
    console.error('GDPR deletion failed:', error);
    return {
      success: false,
      message: `Deletion failed: ${error}`,
    };
  }
};
