import {
  APIGatewayRequestAuthorizerEvent,
  APIGatewayAuthorizerResult,
  PolicyDocument,
  Statement,
} from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

// Environment variables
const USER_POOL_ID = process.env.USER_POOL_ID!;
const CLIENT_ID = process.env.CLIENT_ID!;
const REGION = process.env.AWS_REGION || 'us-east-1';

// Create JWT verifier
const verifier = CognitoJwtVerifier.create({
  userPoolId: USER_POOL_ID,
  tokenUse: 'access',
  clientId: CLIENT_ID,
});

/**
 * Lambda authorizer for WebSocket API Gateway
 * Validates JWT tokens from Cognito User Pool
 */
export const handler = async (
  event: APIGatewayRequestAuthorizerEvent
): Promise<APIGatewayAuthorizerResult> => {
  console.log('Authorizer event:', JSON.stringify(event, null, 2));

  try {
    // Extract token from query string or headers
    const token = extractToken(event);

    if (!token) {
      console.error('No token provided');
      throw new Error('Unauthorized');
    }

    // Verify JWT token
    const payload = await verifier.verify(token);
    console.log('Token verified successfully:', payload);

    // Extract user information
    const principalId = payload.sub;
    const username = payload.username || payload['cognito:username'];
    const groups = payload['cognito:groups'] || [];

    // Generate allow policy
    const policy = generatePolicy(
      principalId,
      'Allow',
      event.methodArn,
      {
        username,
        groups: JSON.stringify(groups),
        email: payload.email || '',
      }
    );

    console.log('Generated policy:', JSON.stringify(policy, null, 2));
    return policy;
  } catch (error) {
    console.error('Authorization failed:', error);
    
    // Return deny policy
    return generatePolicy('user', 'Deny', event.methodArn);
  }
};

/**
 * Extract JWT token from event
 */
function extractToken(event: APIGatewayRequestAuthorizerEvent): string | null {
  // Try query string parameter
  if (event.queryStringParameters?.token) {
    return event.queryStringParameters.token;
  }

  // Try Authorization header
  if (event.headers?.Authorization) {
    const authHeader = event.headers.Authorization;
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }
    return authHeader;
  }

  // Try lowercase authorization header
  if (event.headers?.authorization) {
    const authHeader = event.headers.authorization;
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }
    return authHeader;
  }

  return null;
}

/**
 * Generate IAM policy for API Gateway
 */
function generatePolicy(
  principalId: string,
  effect: 'Allow' | 'Deny',
  resource: string,
  context?: Record<string, string>
): APIGatewayAuthorizerResult {
  const policyDocument: PolicyDocument = {
    Version: '2012-10-17',
    Statement: [
      {
        Action: 'execute-api:Invoke',
        Effect: effect,
        Resource: resource,
      } as Statement,
    ],
  };

  const authResponse: APIGatewayAuthorizerResult = {
    principalId,
    policyDocument,
  };

  // Add context if provided (will be available in Lambda integration)
  if (context) {
    authResponse.context = context;
  }

  return authResponse;
}
