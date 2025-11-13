"""
AgentCore Memory client for persistent context storage
"""

import logging
from typing import Optional, Dict, Any
from datetime import datetime
import json

import boto3
from botocore.exceptions import ClientError

from .models import AgentContext
from .config import SupervisorAgentConfig


logger = logging.getLogger(__name__)


class AgentCoreMemoryClient:
    """
    Client for interacting with AgentCore Memory service
    """
    
    def __init__(self, config: SupervisorAgentConfig):
        """
        Initialize AgentCore Memory client
        
        Args:
            config: Supervisor Agent configuration
        """
        self.config = config
        self.memory_endpoint = config.agentcore.memory_endpoint
        self.region = config.agentcore.region
        
        # Initialize AWS Bedrock Agent client
        self.bedrock_agent = boto3.client(
            'bedrock-agent-runtime',
            region_name=self.region
        )
        
        self.short_term_retention = config.memory.short_term_retention_seconds
        self.long_term_retention = config.memory.long_term_retention_days
    
    async def create_session(self, session_id: str, initial_context: AgentContext) -> bool:
        """
        Create a new memory session
        
        Args:
            session_id: Unique session identifier
            initial_context: Initial agent context
            
        Returns:
            True if successful, False otherwise
        """
        try:
            # Store initial context in AgentCore Memory
            response = self.bedrock_agent.put_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=session_id,
                memoryType='SESSION_SUMMARY',
                memoryContents=[{
                    'sessionSummary': {
                        'summary': f"Call session started for client {initial_context.client_phone}",
                        'memoryId': session_id
                    }
                }]
            )
            
            logger.info(f"Created memory session {session_id}")
            return True
            
        except ClientError as e:
            logger.error(f"Failed to create memory session: {e}")
            return False
    
    async def get_context(self, session_id: str) -> Optional[AgentContext]:
        """
        Retrieve agent context from memory
        
        Args:
            session_id: Session identifier
            
        Returns:
            Agent context or None if not found
        """
        try:
            response = self.bedrock_agent.get_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=session_id,
                memoryType='SESSION_SUMMARY'
            )
            
            # Parse memory contents
            memory_contents = response.get('memoryContents', [])
            if not memory_contents:
                logger.warning(f"No memory found for session {session_id}")
                return None
            
            # Extract context from memory
            session_summary = memory_contents[0].get('sessionSummary', {})
            context_data = session_summary.get('summary', '{}')
            
            # Parse context JSON
            context_dict = json.loads(context_data)
            context = AgentContext(**context_dict)
            
            logger.info(f"Retrieved context for session {session_id}")
            return context
            
        except ClientError as e:
            logger.error(f"Failed to retrieve context: {e}")
            return None
        except json.JSONDecodeError as e:
            logger.error(f"Failed to parse context JSON: {e}")
            return None
    
    async def update_context(self, session_id: str, context: AgentContext) -> bool:
        """
        Update agent context in memory
        
        Args:
            session_id: Session identifier
            context: Updated agent context
            
        Returns:
            True if successful, False otherwise
        """
        try:
            # Serialize context to JSON
            context_json = context.model_dump_json()
            
            # Update memory
            response = self.bedrock_agent.put_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=session_id,
                memoryType='SESSION_SUMMARY',
                memoryContents=[{
                    'sessionSummary': {
                        'summary': context_json,
                        'memoryId': session_id
                    }
                }]
            )
            
            logger.debug(f"Updated context for session {session_id}")
            return True
            
        except ClientError as e:
            logger.error(f"Failed to update context: {e}")
            return False
    
    async def store_long_term(
        self,
        client_phone: str,
        data: Dict[str, Any]
    ) -> bool:
        """
        Store data in long-term memory
        
        Args:
            client_phone: Client phone number (used as key)
            data: Data to store
            
        Returns:
            True if successful, False otherwise
        """
        try:
            # Create a unique memory ID for the client
            memory_id = f"client-{client_phone}"
            
            # Store in long-term memory
            response = self.bedrock_agent.put_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=memory_id,
                memoryType='LONG_TERM',
                memoryContents=[{
                    'longTermMemory': {
                        'content': json.dumps(data),
                        'memoryId': memory_id,
                        'timestamp': datetime.utcnow().isoformat()
                    }
                }]
            )
            
            logger.info(f"Stored long-term memory for client {client_phone}")
            return True
            
        except ClientError as e:
            logger.error(f"Failed to store long-term memory: {e}")
            return False
    
    async def get_long_term(self, client_phone: str) -> Optional[Dict[str, Any]]:
        """
        Retrieve long-term memory for a client
        
        Args:
            client_phone: Client phone number
            
        Returns:
            Long-term memory data or None if not found
        """
        try:
            memory_id = f"client-{client_phone}"
            
            response = self.bedrock_agent.get_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=memory_id,
                memoryType='LONG_TERM'
            )
            
            # Parse memory contents
            memory_contents = response.get('memoryContents', [])
            if not memory_contents:
                logger.info(f"No long-term memory found for client {client_phone}")
                return None
            
            # Extract data
            long_term_memory = memory_contents[0].get('longTermMemory', {})
            content = long_term_memory.get('content', '{}')
            
            data = json.loads(content)
            logger.info(f"Retrieved long-term memory for client {client_phone}")
            return data
            
        except ClientError as e:
            logger.error(f"Failed to retrieve long-term memory: {e}")
            return None
        except json.JSONDecodeError as e:
            logger.error(f"Failed to parse long-term memory JSON: {e}")
            return None
    
    async def delete_session(self, session_id: str) -> bool:
        """
        Delete a memory session
        
        Args:
            session_id: Session identifier
            
        Returns:
            True if successful, False otherwise
        """
        try:
            response = self.bedrock_agent.delete_session_memory(
                agentId='supervisor-agent',
                agentAliasId='LATEST',
                sessionId=session_id
            )
            
            logger.info(f"Deleted memory session {session_id}")
            return True
            
        except ClientError as e:
            logger.error(f"Failed to delete memory session: {e}")
            return False
