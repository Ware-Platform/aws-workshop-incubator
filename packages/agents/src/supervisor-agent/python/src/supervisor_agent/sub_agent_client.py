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
        Invoke a sub-agent via Lambda function with error handling and retry logic
        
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
            
            # Get Lambda function name from environment or use agent name
            import os
            function_name_env = f"{request.agent_name.upper().replace('-', '_')}_FUNCTION_NAME"
            function_name = os.environ.get(function_name_env, request.agent_name)
            
            # Prepare payload for the sub-agent
            payload = {
                'action': request.action,
                'parameters': request.parameters,
                'context': request.context
            }
            
            logger.info(f"Invoking sub-agent {request.agent_name} (function: {function_name})")
            
            # Invoke Lambda function with timeout
            lambda_client = boto3.client('lambda', region_name=self.region)
            
            # Wrap invocation with timeout
            try:
                response = await asyncio.wait_for(
                    asyncio.get_event_loop().run_in_executor(
                        None,
                        lambda: lambda_client.invoke(
                            FunctionName=function_name,
                            InvocationType='RequestResponse',
                            Payload=json.dumps(payload).encode('utf-8')
                        )
                    ),
                    timeout=request.timeout_seconds
                )
            except asyncio.TimeoutError:
                raise asyncio.TimeoutError(f"Sub-agent {request.agent_name} timed out after {request.timeout_seconds}s")
            
            # Parse response
            if response.get('FunctionError'):
                error_msg = f"Lambda function error: {response.get('FunctionError')}"
                
                # Check if this is a retryable error
                if retry_count < self.max_retries:
                    wait_time = self._calculate_backoff(retry_count)
                    logger.warning(
                        f"Sub-agent {request.agent_name} function error, "
                        f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                    )
                    await asyncio.sleep(wait_time)
                    return await self.invoke_agent(request, retry_count + 1)
                
                raise Exception(error_msg)
            
            payload_bytes = response['Payload'].read()
            result = json.loads(payload_bytes.decode('utf-8'))
            
            end_time = datetime.utcnow()
            execution_time = (end_time - start_time).total_seconds()
            
            # Check if the sub-agent returned success
            if result.get('success') is False:
                error_info = result.get('error', {'code': 'AGENT_ERROR', 'message': 'Unknown error'})
                
                # Check if error is retryable
                if self._is_retryable_error(error_info) and retry_count < self.max_retries:
                    wait_time = self._calculate_backoff(retry_count)
                    logger.warning(
                        f"Sub-agent {request.agent_name} returned retryable error ({error_info.get('code')}), "
                        f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                    )
                    await asyncio.sleep(wait_time)
                    return await self.invoke_agent(request, retry_count + 1)
                
                return SubAgentResponse(
                    agent_name=request.agent_name,
                    request_id=result.get('request_id', str(uuid.uuid4())),
                    timestamp=end_time.isoformat(),
                    success=False,
                    error=error_info,
                    metadata={
                        'execution_time': execution_time,
                        'mcp_server': agent_config.get('mcp_server'),
                        'retry_count': retry_count
                    }
                )
            
            # Extract data from result
            # Service Desk Agent returns 'tickets', Knowledgebase Agent returns 'articles'
            data = result.get('tickets') or result.get('articles') or result.get('data')
            
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=result.get('request_id', str(uuid.uuid4())),
                timestamp=end_time.isoformat(),
                success=True,
                data=data,
                metadata={
                    'execution_time': execution_time,
                    'mcp_server': agent_config.get('mcp_server'),
                    'retry_count': retry_count,
                    **result.get('metadata', {})
                }
            )
            
        except ClientError as e:
            error_code = e.response.get('Error', {}).get('Code', '')
            
            # Handle retryable errors with exponential backoff
            if self._is_retryable_aws_error(error_code) and retry_count < self.max_retries:
                wait_time = self._calculate_backoff(retry_count)
                logger.warning(
                    f"Sub-agent {request.agent_name} AWS error ({error_code}), "
                    f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                )
                await asyncio.sleep(wait_time)
                return await self.invoke_agent(request, retry_count + 1)
            
            # Return error response
            logger.error(f"Sub-agent invocation failed after {retry_count} retries: {e}")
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
                    'retry_count': retry_count,
                    'max_retries': self.max_retries
                }
            )
        
        except asyncio.TimeoutError as e:
            # Retry on timeout
            if retry_count < self.max_retries:
                wait_time = self._calculate_backoff(retry_count)
                logger.warning(
                    f"Sub-agent {request.agent_name} timed out, "
                    f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                )
                await asyncio.sleep(wait_time)
                return await self.invoke_agent(request, retry_count + 1)
            
            logger.error(f"Sub-agent {request.agent_name} timed out after {retry_count} retries")
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': 'TIMEOUT',
                    'message': f"Sub-agent timed out after {request.timeout_seconds} seconds"
                },
                metadata={
                    'timeout_seconds': request.timeout_seconds,
                    'retry_count': retry_count,
                    'max_retries': self.max_retries
                }
            )
        
        except Exception as e:
            # Retry on unexpected errors
            if retry_count < self.max_retries:
                wait_time = self._calculate_backoff(retry_count)
                logger.warning(
                    f"Sub-agent {request.agent_name} unexpected error, "
                    f"retrying in {wait_time}s... (attempt {retry_count + 1}/{self.max_retries})"
                )
                await asyncio.sleep(wait_time)
                return await self.invoke_agent(request, retry_count + 1)
            
            logger.error(f"Unexpected error invoking sub-agent after {retry_count} retries: {e}", exc_info=True)
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=str(uuid.uuid4()),
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                error={
                    'code': 'UNKNOWN_ERROR',
                    'message': str(e)
                },
                metadata={
                    'retry_count': retry_count,
                    'max_retries': self.max_retries
                }
            )
    
    def _calculate_backoff(self, retry_count: int) -> float:
        """
        Calculate exponential backoff wait time
        
        Args:
            retry_count: Current retry attempt
            
        Returns:
            Wait time in seconds
        """
        # Exponential backoff: 1s, 2s, 4s, 8s, etc.
        base_delay = 1.0
        max_delay = 30.0
        
        delay = min(base_delay * (2 ** retry_count), max_delay)
        
        # Add jitter to prevent thundering herd
        import random
        jitter = random.uniform(0, 0.1 * delay)
        
        return delay + jitter
    
    def _is_retryable_aws_error(self, error_code: str) -> bool:
        """
        Check if an AWS error code is retryable
        
        Args:
            error_code: AWS error code
            
        Returns:
            True if retryable
        """
        retryable_codes = [
            'ThrottlingException',
            'ServiceUnavailable',
            'TooManyRequestsException',
            'RequestTimeout',
            'InternalServerError',
            'ServiceException'
        ]
        return error_code in retryable_codes
    
    def _is_retryable_error(self, error: Dict[str, str]) -> bool:
        """
        Check if a sub-agent error is retryable
        
        Args:
            error: Error dictionary with 'code' and 'message'
            
        Returns:
            True if retryable
        """
        error_code = error.get('code', '')
        
        retryable_codes = [
            'MCP_SERVER_UNAVAILABLE',
            'MCP_SERVER_TIMEOUT',
            'CONNECTION_ERROR',
            'RATE_LIMIT',
            'TEMPORARY_ERROR'
        ]
        
        return error_code in retryable_codes
    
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
        Invoke multiple sub-agents in parallel with error handling
        
        This method implements graceful degradation by:
        - Executing all requests in parallel
        - Catching and handling exceptions for individual requests
        - Returning partial results even if some requests fail
        
        Args:
            requests: List of sub-agent requests
            
        Returns:
            List of sub-agent responses (may include error responses)
        """
        if not requests:
            logger.warning("No sub-agent requests to invoke")
            return []
        
        logger.info(f"Invoking {len(requests)} sub-agents in parallel")
        
        # Create tasks for parallel execution
        tasks = [self.invoke_agent(request) for request in requests]
        
        # Execute all tasks, catching exceptions
        responses = await asyncio.gather(*tasks, return_exceptions=True)
        
        # Handle any exceptions that weren't caught by invoke_agent
        results = []
        for i, response in enumerate(responses):
            if isinstance(response, Exception):
                logger.error(
                    f"Sub-agent request {i} ({requests[i].agent_name}) raised unhandled exception: {response}",
                    exc_info=response
                )
                results.append(SubAgentResponse(
                    agent_name=requests[i].agent_name,
                    request_id=str(uuid.uuid4()),
                    timestamp=datetime.utcnow().isoformat(),
                    success=False,
                    error={
                        'code': 'UNHANDLED_EXCEPTION',
                        'message': str(response)
                    },
                    metadata={
                        'exception_type': type(response).__name__
                    }
                ))
            else:
                results.append(response)
        
        # Log summary
        success_count = sum(1 for r in results if r.success)
        failure_count = len(results) - success_count
        
        logger.info(
            f"Sub-agent invocation complete: {success_count} succeeded, {failure_count} failed"
        )
        
        return results
    
    async def invoke_with_fallback(
        self,
        request: SubAgentRequest,
        fallback_data: Optional[Dict[str, Any]] = None
    ) -> SubAgentResponse:
        """
        Invoke a sub-agent with fallback data if it fails
        
        Args:
            request: Sub-agent request
            fallback_data: Optional fallback data to return on failure
            
        Returns:
            Sub-agent response (with fallback data if failed and fallback provided)
        """
        response = await self.invoke_agent(request)
        
        # If failed and fallback data provided, return success with fallback
        if not response.success and fallback_data is not None:
            logger.info(
                f"Sub-agent {request.agent_name} failed, using fallback data"
            )
            return SubAgentResponse(
                agent_name=request.agent_name,
                request_id=response.request_id,
                timestamp=response.timestamp,
                success=True,
                data=fallback_data,
                metadata={
                    **response.metadata,
                    'fallback': True,
                    'original_error': response.error
                }
            )
        
        return response
