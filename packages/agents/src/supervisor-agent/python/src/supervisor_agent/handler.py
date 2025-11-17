"""
Lambda handler for Supervisor Agent

This handler is invoked by AWS Lambda when deployed to AgentCore Runtime.
"""

import json
import logging
import os
from typing import Dict, Any

from .agent import SupervisorAgent
from .config import SupervisorAgentConfig, AgentCoreConfig
from .models import TranscriptionEvent, AgentContext

# Configure logging
logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Global agent instance (reused across Lambda invocations)
_agent: SupervisorAgent = None


def get_agent() -> SupervisorAgent:
    """
    Get or create the Supervisor Agent instance
    
    Returns:
        Supervisor Agent instance
    """
    global _agent
    
    if _agent is None:
        # Load configuration from environment variables
        config = SupervisorAgentConfig(
            agent_name=os.environ.get("AGENT_NAME", "supervisor-agent"),
            agent_version=os.environ.get("AGENT_VERSION", "1.0.0"),
            agentcore=AgentCoreConfig(
                memory_endpoint=os.environ["AGENTCORE_MEMORY_ENDPOINT"],
                gateway_endpoint=os.environ["AGENTCORE_GATEWAY_ENDPOINT"],
                identity_endpoint=os.environ["AGENTCORE_IDENTITY_ENDPOINT"],
                runtime_endpoint=os.environ["AGENTCORE_RUNTIME_ENDPOINT"],
                region=os.environ.get("AWS_REGION", "us-east-1")
            ),
            websocket_endpoint=os.environ.get("WEBSOCKET_API_ENDPOINT"),
            log_level=os.environ.get("LOG_LEVEL", "INFO"),
            intent_analysis_model=os.environ.get(
                "INTENT_ANALYSIS_MODEL",
                "anthropic.claude-3-sonnet-20240229-v1:0"
            ),
            max_sub_agent_retries=int(os.environ.get("MAX_SUB_AGENT_RETRIES", "3")),
            sub_agent_timeout_seconds=int(os.environ.get("SUB_AGENT_TIMEOUT_SECONDS", "30"))
        )
        
        # Load sub-agents configuration
        sub_agents_config_path = os.environ.get(
            "SUB_AGENTS_CONFIG",
            "/opt/config/sub-agents.json"
        )
        
        try:
            with open(sub_agents_config_path, 'r') as f:
                sub_agents_config = json.load(f)
        except FileNotFoundError:
            logger.warning(f"Sub-agents config not found at {sub_agents_config_path}, using empty config")
            sub_agents_config = {"sub_agents": []}
        
        _agent = SupervisorAgent(config, sub_agents_config)
        logger.info("Supervisor Agent initialized")
    
    return _agent


async def handle_transcription_event(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Handle a transcription event
    
    Args:
        event: Lambda event containing transcription data
    
    Returns:
        Response with updated context
    """
    agent = get_agent()
    
    # Parse transcription event
    transcription = TranscriptionEvent(**event["transcription"])
    
    # Get existing context if provided
    context = None
    if "context" in event:
        context = AgentContext(**event["context"])
    
    # Process transcription
    updated_context = await agent.process_transcription(transcription, context)
    
    return {
        "statusCode": 200,
        "body": json.dumps({
            "context": updated_context.model_dump(),
            "session_id": updated_context.session_id
        })
    }


async def handle_transcription_batch(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Handle a batch of transcription events from Event Router
    
    Args:
        event: Lambda event containing batch of transcription events
    
    Returns:
        Response with processing results
    """
    agent = get_agent()
    
    session_id = event.get("sessionId")
    events = event.get("events", [])
    
    if not session_id or not events:
        return {
            "statusCode": 400,
            "body": json.dumps({
                "error": "Missing sessionId or events"
            })
        }
    
    logger.info(f"Processing batch of {len(events)} transcription events for session {session_id}")
    
    # Load context for this session
    context = None
    
    # Process each event in the batch
    processed_count = 0
    for event_data in events:
        try:
            # Parse transcription event
            transcription = TranscriptionEvent(
                session_id=event_data.get("sessionId", session_id),
                timestamp=event_data.get("timestamp"),
                speaker=event_data.get("speaker"),
                text=event_data.get("text"),
                is_partial=event_data.get("isPartial", False),
                confidence=event_data.get("confidence", 0.0),
                sentiment=event_data.get("sentiment")
            )
            
            # Process transcription
            context = await agent.process_transcription(transcription, context)
            processed_count += 1
            
        except Exception as e:
            logger.error(f"Error processing transcription event: {e}", exc_info=True)
            # Continue processing other events
    
    logger.info(f"Successfully processed {processed_count}/{len(events)} events")
    
    import time
    
    return {
        "success": True,
        "requestId": f"batch-{session_id}-{int(time.time() * 1000)}",
        "output": {
            "session_id": session_id,
            "processed_count": processed_count,
            "total_count": len(events)
        }
    }


async def handle_session_start(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Handle session start event
    
    Args:
        event: Lambda event containing session data
    
    Returns:
        Response with new context
    """
    agent = get_agent()
    
    session_id = event["session_id"]
    client_phone = event["client_phone"]
    operator_id = event["operator_id"]
    
    context = await agent.start_session(session_id, client_phone, operator_id)
    
    return {
        "statusCode": 200,
        "body": json.dumps({
            "context": context.model_dump(),
            "session_id": context.session_id
        })
    }


async def handle_session_end(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Handle session end event
    
    Args:
        event: Lambda event containing session data
    
    Returns:
        Response confirming session end
    """
    agent = get_agent()
    
    context = AgentContext(**event["context"])
    
    await agent.end_session(context)
    
    return {
        "statusCode": 200,
        "body": json.dumps({
            "message": "Session ended successfully",
            "session_id": context.session_id
        })
    }


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """
    Main Lambda handler
    
    Args:
        event: Lambda event
        context: Lambda context
    
    Returns:
        Lambda response
    """
    import asyncio
    import time
    
    try:
        logger.info(f"Received event: {json.dumps(event)}")
        
        # Determine event type
        action = event.get("action")
        event_type = event.get("type", "transcription")
        
        # Handle different event types
        if action == "process_transcription_batch":
            result = asyncio.run(handle_transcription_batch(event))
        elif event_type == "transcription":
            result = asyncio.run(handle_transcription_event(event))
        elif event_type == "session_start" or action == "start_session":
            result = asyncio.run(handle_session_start(event))
        elif event_type == "session_end" or action == "end_session":
            result = asyncio.run(handle_session_end(event))
        else:
            return {
                "statusCode": 400,
                "body": json.dumps({
                    "error": f"Unknown event type: {event_type} or action: {action}"
                })
            }
        
        return result
        
    except Exception as e:
        logger.error(f"Error processing event: {str(e)}", exc_info=True)
        return {
            "statusCode": 500,
            "body": json.dumps({
                "error": str(e)
            })
        }
