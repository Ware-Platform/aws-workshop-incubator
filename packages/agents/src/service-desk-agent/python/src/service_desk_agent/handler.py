"""
AWS Lambda handler for Service Desk Agent
"""

import json
import logging
import os
from typing import Dict, Any

from .agent import ServiceDeskAgent
from .config import ServiceDeskAgentConfig, AgentCoreConfig, HaloPSAConfig
from .models import ServiceDeskAgentRequest


logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


# Global agent instance (reused across Lambda invocations)
_agent_instance = None


def get_agent() -> ServiceDeskAgent:
    """
    Get or create Service Desk Agent instance
    
    Returns:
        Service Desk Agent instance
    """
    global _agent_instance
    
    if _agent_instance is None:
        # Load configuration from environment variables
        config = ServiceDeskAgentConfig(
            agent_name=os.environ.get('AGENT_NAME', 'service-desk-agent'),
            agent_version=os.environ.get('AGENT_VERSION', '1.0.0'),
            agentcore=AgentCoreConfig(
                gateway_endpoint=os.environ['AGENTCORE_GATEWAY_ENDPOINT'],
                identity_endpoint=os.environ['AGENTCORE_IDENTITY_ENDPOINT'],
                runtime_endpoint=os.environ['AGENTCORE_RUNTIME_ENDPOINT'],
                region=os.environ.get('AWS_REGION', 'us-east-1')
            ),
            halopsa=HaloPSAConfig(
                mcp_server_name=os.environ.get('HALOPSA_MCP_SERVER_NAME', 'halopsa-mcp-server'),
                timeout_seconds=int(os.environ.get('HALOPSA_TIMEOUT_SECONDS', '30')),
                max_retries=int(os.environ.get('HALOPSA_MAX_RETRIES', '3')),
                rate_limit_per_second=int(os.environ.get('HALOPSA_RATE_LIMIT', '10'))
            ),
            log_level=os.environ.get('LOG_LEVEL', 'INFO'),
            response_timeout_seconds=int(os.environ.get('RESPONSE_TIMEOUT_SECONDS', '30'))
        )
        
        _agent_instance = ServiceDeskAgent(config)
        logger.info("Service Desk Agent initialized")
    
    return _agent_instance


async def process_event(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Process Lambda event
    
    Args:
        event: Lambda event
        
    Returns:
        Response dictionary
    """
    try:
        # Parse request - handle both API Gateway and direct Lambda invocation
        if isinstance(event.get('body'), str):
            body = json.loads(event['body'])
        else:
            body = event.get('body', event)
        
        # Extract action and parameters from the request
        action = body.get('action')
        parameters = body.get('parameters', {})
        context_data = body.get('context', {})
        
        if not action:
            raise ValueError("Missing 'action' in request")
        
        # Create ServiceDeskAgentRequest
        request = ServiceDeskAgentRequest(
            action=action,
            parameters=parameters
        )
        
        # Get agent instance
        agent = get_agent()
        
        # Process request
        response = await agent.process_request(request)
        
        # Format response for Supervisor Agent
        result = {
            'success': response.success,
            'request_id': response.request_id,
            'timestamp': response.timestamp,
            'tickets': [ticket.model_dump() for ticket in response.tickets] if response.tickets else [],
            'error': response.error,
            'metadata': response.metadata
        }
        
        # Return response
        return result
        
    except Exception as e:
        logger.error(f"Error processing event: {e}", exc_info=True)
        
        return {
            'success': False,
            'error': {
                'code': type(e).__name__,
                'message': str(e)
            },
            'tickets': [],
            'metadata': {}
        }


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """
    AWS Lambda handler function
    
    Args:
        event: Lambda event
        context: Lambda context
        
    Returns:
        Response dictionary
    """
    import asyncio
    
    # Run async handler
    loop = asyncio.get_event_loop()
    return loop.run_until_complete(process_event(event))
