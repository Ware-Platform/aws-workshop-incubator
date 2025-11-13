"""
Sub-agent client for delegating tasks to specialized agents
"""

import asyncio
import logging
from typing import Dict, Any, Optional
from datetime import datetime
import json
import uuid

import boto3
from botocore.exceptions import ClientError

from .models import SubAgentRequest, SubAgentResponse
from .config import SupervisorAgentConfig


logger = logging.getLogger(__name__)


class SubAgentClient:
    """
    Client for invoking sub-agents via AgentCore Runtime
    """
    
    def __init__(self, config: SupervisorAgentConfig, sub_agents_config: Dict[str, Any]):
        """
        Initialize sub-agent client
        
        Args:
            config: Supervisor Agent configuration
            sub_agents_config: Sub-agents configuration from registry
        """
        self.config = config
        self.sub_agents = {
            agent['name']: agent
            for agent in sub_agents_config.get('sub_agents', [])
            if agent.get('enabled', True)
        }
        
        self.runtime_endpoint = config.agentcore.runtime_endpoint
        self.region = config.agentcore.region
        self.max_retries = config.max_sub_agent_retries
        self.timeout = config.sub_agent_timeout_seconds
        
        # Initialize AWS Bedrock Agent Runtime client
        self.bedrock_runtime = boto3.client(
            'bedrock-agent-runtime',
            region_name=self.region
        )
        
        logger.info(f"Initialized sub-agent client with {len(self.sub_agents)} agents")
    
    def get_agent_for_capability(self, capability: str) -> Optional[str]:
        """
        Find an agent that supports a specific capability
        
        Args:
            capability: Capability name (e.g., 'query_by_phone')
            
        Returns:
            Agent name or None if not found
        """
        for agent_name, agent_config in self.sub_agents.items():
            if capability in agent_config.get('capabilities', []):
                return agent_name
        
        logger.warning(f"No agent found for capability: {capability}")
        return None
    
    async def invoke_agent(
        self,
        request: SubAgentRequest,
        retry_count: int = 0
    ) -> SubAgentResponse:
        """
        Invoke a sub-agent
        
        Args:
            request: Sub-agent request
            retry_count: Current retry attempt
            
        Returns:
            Sub-agent response
        """
        agent_config = self.sub_agents.get(request.agent_name)
        if not agent_config:
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': 'AGENT_NOT_FOUND',
                    'message': f"Sub-agent '{request.agent_name}' not found in registry"
                },
                metadata={}
            )
        
        try:
            start_time = datetime.utcnow()
            
            # Prepare input for the agent
            input_text = json.dumps({
                'action': request.action,
                'parameters': request.parameters,
                'context': request.context
            })
            
            # Invoke agent via Bedrock Agent Runtime
            response = self.bedrock_runtime.invoke_agent(
                agentId=request.agent_name,
                agentAliasId='LATEST',
                sessionId=f"supervisor-{uuid.uuid4()}",
                inputText=input_text,
                enableTrace=True
            )
            
            # Parse response
            result = self._parse_agent_response(response)
            
            end_time = datetime.utcnow()
            execution_time = (end_time - start_time).total_seconds()
            
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=end_time.isoformat(),
                success=True,
                data=result,
                metadata={
                    'execution_time': execution_time,
                    'mcp_server': agent_config.get('mcp_server')
                }
            )
            
        except ClientError as e:
            error_code = e.response.get('Error', {}).get('Code', '')
            
            # Handle retryable errors
            if error_code in ['ThrottlingException', 'ServiceUnavailable'] and retry_count < self.max_retries:
                wait_time = 2 ** retry_count  # Exponential backoff
                logger.warning(
                    f"Sub-agent {request.agent_name} error ({error_code}), "
                    f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                )
                await asyncio.sleep(wait_time)
                return await self.invoke_agent(request, retry_count + 1)
            
            # Return error response
            logger.error(f"Sub-agent invocation failed: {e}")
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': error_code or 'INVOCATION_ERROR',
                    'message': str(e)
                },
                metadata={
                    'retry_count': retry_count
                }
            )
        
        except asyncio.TimeoutError:
            logger.error(f"Sub-agent {request.agent_name} timed out after {self.timeout}s")
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': 'TIMEOUT',
                    'message': f"Sub-agent timed out after {self.timeout} seconds"
                },
                metadata={
                    'timeout_seconds': self.timeout
                }
            )
        
        except Exception as e:
            logger.error(f"Unexpected error invoking sub-agent: {e}")
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': 'UNKNOWN_ERROR',
                    'message': str(e)
                },
                metadata={}
            )
    
    def _parse_agent_response(self, response: Dict[str, Any]) -> Dict[str, Any]:
        """
        Parse response from Bedrock Agent Runtime
        
        Args:
            response: Raw response from agent
            
        Returns:
            Parsed response data
        """
        # Extract completion from streaming response
        completion = response.get('completion', [])
        
        if not completion:
            return {}
        
        # Parse the completion text as JSON
        try:
            result = json.loads(completion[0].get('text', '{}'))
            return result
        except json.JSONDecodeError:
            logger.error("Failed to parse agent response as JSON")
            return {'raw_text': completion[0].get('text', '')}
    
    async def invoke_multiple(
        self,
        requests: list[SubAgentRequest]
    ) -> list[SubAgentResponse]:
        """
        Invoke multiple sub-agents in parallel
        
        Args:
            requests: List of sub-agent requests
            
        Returns:
            List of sub-agent responses
        """
        tasks = [self.invoke_agent(request) for request in requests]
        responses = await asyncio.gather(*tasks, return_exceptions=True)
        
        # Handle any exceptions
        results = []
        for i, response in enumerate(responses):
            if isinstance(response, Exception):
                logger.error(f"Sub-agent request {i} raised exception: {response}")
                results.append(SubAgentResponse(
                    agent_name=requests[i].agent_name,
                    request_id=str(uuid.uuid4()),
                    timestamp=datetime.utcnow().isoformat(),
                    success=False,
                    error={
                        'code': 'EXCEPTION',
                        'message': str(response)
                    },
                    metadata={}
                ))
            else:
                results.append(response)
        
        return results
