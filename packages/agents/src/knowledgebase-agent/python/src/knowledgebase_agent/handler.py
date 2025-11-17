"""
Lambda handler for Knowledgebase Agent
"""

import json
import logging
import asyncio
from typing import Dict, Any

from .agent import KnowledgebaseAgent
from .config import KnowledgebaseAgentConfig
from .models import KnowledgebaseAgentRequest, KnowledgebaseAgentResponse


logger = logging.getLogger(__name__)


# Global agent instance (reused across Lambda invocations)
_agent_instance = None


def get_agent() -> KnowledgebaseAgent:
    """
    Get or create agent instance
    
    Returns:
        KnowledgebaseAgent instance
    """
    global _agent_instance
    
    if _agent_instance is None:
        # Load configuration
        config = KnowledgebaseAgentConfig.from_file("config/agent-config.json")
        
        # Create agent
        _agent_instance = KnowledgebaseAgent(config)
        logger.info("Created new Knowledgebase Agent instance")
    
    return _agent_instance


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """
    AWS Lambda handler for Knowledgebase Agent
    
    Args:
        event: Lambda event containing agent request
        context: Lambda context
        
    Returns:
        Lambda response with agent response
    """
    logger.info(f"Received event: {json.dumps(event)}")
    
    try:
        # Get agent instance
        agent = get_agent()
        
        # Parse request
        request_data = event.get('body', event)
        if isinstance(request_data, str):
            request_data = json.loads(request_data)
        
        request = KnowledgebaseAgentRequest(**request_data)
        
        # Process request (run async function in sync context)
        loop = asyncio.get_event_loop()
        response = loop.run_until_complete(agent.process_request(request))
        
        # Return response
        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json'
            },
            'body': json.dumps(response.model_dump())
        }
        
    except Exception as e:
        logger.error(f"Handler failed: {e}", exc_info=True)
        
        # Return error response
        error_response = KnowledgebaseAgentResponse(
            request_id="error",
            timestamp="",
            success=False,
            articles=[],
            error={
                "code": type(e).__name__,
                "message": str(e)
            },
            metadata={}
        )
        
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json'
            },
            'body': json.dumps(error_response.model_dump())
        }
