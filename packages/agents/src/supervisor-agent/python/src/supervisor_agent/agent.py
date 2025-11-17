"""
Supervisor Agent implementation

Main orchestration agent that processes transcription events,
analyzes intent, and delegates to specialized sub-agents.
"""

from typing import Optional, Dict, Any, List
import logging
from datetime import datetime
import json
import uuid

from .config import SupervisorAgentConfig
from .models import (
    TranscriptionEvent,
    AgentContext,
    Intent,
    SubAgentRequest,
    SubAgentResponse,
    InsightData
)
from .memory_client import AgentCoreMemoryClient
from .sub_agent_client import SubAgentClient
from .intent_analyzer import IntentAnalyzer

logger = logging.getLogger(__name__)


class SupervisorAgent:
    """
    Supervisor Agent for orchestrating call handling
    
    This agent processes transcription events, analyzes client intent,
    and delegates to specialized sub-agents.
    """
    
    def __init__(
        self,
        config: SupervisorAgentConfig,
        sub_agents_config: Dict[str, Any]
    ):
        """
        Initialize Supervisor Agent
        
        Args:
            config: Agent configuration
            sub_agents_config: Sub-agents registry configuration
        """
        self.config = config
        self.logger = logging.getLogger(f"{__name__}.{config.agent_name}")
        self.logger.setLevel(config.log_level)
        
        # Initialize clients
        self.memory_client = AgentCoreMemoryClient(config)
        self.sub_agent_client = SubAgentClient(config, sub_agents_config)
        self.intent_analyzer = IntentAnalyzer(config)
        
        self.logger.info(
            f"Initialized {config.agent_name} v{config.agent_version}"
        )
    
    async def process_transcription(
        self,
        event: TranscriptionEvent,
        context: Optional[AgentContext] = None
    ) -> AgentContext:
        """
        Process a transcription event
        
        This is the main processing method that:
        1. Updates context with new transcription
        2. Analyzes intent
        3. Delegates to sub-agents as needed
        4. Stores results in memory
        
        Args:
            event: Transcription event to process
            context: Existing agent context (if any)
        
        Returns:
            Updated agent context
        """
        self.logger.info(
            f"Processing transcription event for session {event.session_id} "
            f"(speaker: {event.speaker}, partial: {event.is_partial})"
        )
        
        # Skip partial transcriptions for intent analysis
        if event.is_partial:
            self.logger.debug("Skipping partial transcription for intent analysis")
            if context:
                context.add_transcription(event, self.config.memory.max_context_messages)
            return context
        
        # Load or create context
        if context is None:
            context = await self.memory_client.get_context(event.session_id)
            if context is None:
                self.logger.warning(
                    f"No context found for session {event.session_id}, creating new context"
                )
                context = AgentContext(
                    session_id=event.session_id,
                    start_time=datetime.utcnow().isoformat()
                )
        
        # Add transcription to context
        context.add_transcription(event, self.config.memory.max_context_messages)
        
        # Only analyze CLIENT speech for intent
        if event.speaker == "CLIENT":
            # Analyze intent
            use_llm = len(context.recent_transcription) >= 5
            intent = await self.intent_analyzer.analyze(context, event, use_llm=use_llm)
            
            self.logger.info(
                f"Intent analysis: ticket_lookup={intent.requires_ticket_lookup}, "
                f"knowledge={intent.requires_knowledge}, "
                f"keywords={intent.keywords}, priority={intent.priority}"
            )
            
            # Update context with intent
            context.current_intent = intent
            if intent.keywords:
                context.active_topics.extend(intent.keywords)
                # Keep unique topics
                context.active_topics = list(set(context.active_topics))
            
            # Delegate to sub-agents based on intent
            await self._delegate_to_sub_agents(context, intent)
        
        # Update memory
        await self.memory_client.update_context(event.session_id, context)
        
        return context
    
    async def _delegate_to_sub_agents(
        self,
        context: AgentContext,
        intent: Intent
    ) -> None:
        """
        Delegate tasks to sub-agents based on analyzed intent with graceful degradation
        
        Args:
            context: Current agent context
            intent: Analyzed intent
        """
        requests: List[SubAgentRequest] = []
        
        # Create ticket lookup request if needed
        if intent.requires_ticket_lookup and context.client_phone:
            ticket_agent = self.sub_agent_client.get_agent_for_capability('query_by_phone')
            if ticket_agent:
                requests.append(SubAgentRequest(
                    agent_name=ticket_agent,
                    action='query_by_phone',
                    parameters={'phone_number': context.client_phone},
                    context={
                        'session_id': context.session_id,
                        'keywords': intent.keywords,
                        'priority': intent.priority
                    },
                    timeout_seconds=self.config.sub_agent_timeout_seconds
                ))
                self.logger.info(f"Delegating ticket lookup to {ticket_agent}")
            else:
                self.logger.warning("No agent available for ticket lookup capability")
                # Send notification that ticket lookup is unavailable
                await self._send_capability_unavailable_insight(
                    context,
                    'ticket lookup',
                    'query_by_phone'
                )
        
        # Create knowledge base search request if needed
        if intent.requires_knowledge and intent.keywords:
            kb_agent = self.sub_agent_client.get_agent_for_capability('search')
            if kb_agent:
                requests.append(SubAgentRequest(
                    agent_name=kb_agent,
                    action='search',
                    parameters={
                        'query': ' '.join(intent.keywords),
                        'limit': 5
                    },
                    context={
                        'session_id': context.session_id,
                        'issue_summary': intent.summary
                    },
                    timeout_seconds=self.config.sub_agent_timeout_seconds
                ))
                self.logger.info(f"Delegating knowledge search to {kb_agent}")
            else:
                self.logger.warning("No agent available for knowledge search capability")
                # Send notification that knowledge search is unavailable
                await self._send_capability_unavailable_insight(
                    context,
                    'knowledge base search',
                    'search'
                )
        
        # Execute requests in parallel with graceful degradation
        if requests:
            # Store requests in context
            for request in requests:
                context.add_sub_agent_request(request)
            
            # Invoke sub-agents
            responses = await self.sub_agent_client.invoke_multiple(requests)
            
            # Track success/failure counts for logging
            success_count = 0
            failure_count = 0
            
            # Process responses
            for response in responses:
                context.add_sub_agent_response(response)
                
                if response.success:
                    success_count += 1
                    # Create insight for Web App
                    await self._send_insight(context, response)
                else:
                    failure_count += 1
                    # Send error notification with fallback message
                    await self._send_error_insight(context, response)
            
            # Log delegation results
            self.logger.info(
                f"Sub-agent delegation complete: {success_count} succeeded, {failure_count} failed "
                f"(graceful degradation: {failure_count > 0 and success_count > 0})"
            )
            
            # If all sub-agents failed, send a general fallback message
            if failure_count > 0 and success_count == 0:
                await self._send_general_fallback_insight(context, intent)
    
    async def _send_capability_unavailable_insight(
        self,
        context: AgentContext,
        capability_name: str,
        capability_id: str
    ) -> None:
        """
        Send insight when a capability is not available
        
        Args:
            context: Current agent context
            capability_name: User-friendly capability name
            capability_id: Capability identifier
        """
        insight = InsightData(
            type='error',
            timestamp=datetime.utcnow().isoformat(),
            data={
                'capability': capability_id,
                'message': f"The {capability_name} feature is not currently configured. "
                          f"You can continue assisting the client manually.",
                'is_temporary': False
            },
            session_id=context.session_id
        )
        
        context.add_insight(insight)
        
        # Create a mock response for publishing
        mock_response = SubAgentResponse(
            agent_name=f"capability-{capability_id}",
            request_id=str(uuid.uuid4()),
            timestamp=datetime.utcnow().isoformat(),
            success=False,
            error={
                'code': 'CAPABILITY_UNAVAILABLE',
                'message': f"No agent registered for capability: {capability_id}"
            },
            metadata={}
        )
        
        await self._publish_insight(insight, mock_response)
        
        self.logger.warning(f"Capability '{capability_name}' ({capability_id}) is not available")
    
    async def _send_general_fallback_insight(
        self,
        context: AgentContext,
        intent: Intent
    ) -> None:
        """
        Send general fallback insight when all sub-agents fail
        
        Args:
            context: Current agent context
            intent: Analyzed intent
        """
        # Generate helpful fallback information based on intent
        fallback_data = {
            'message': 'All automated assistance services are currently unavailable. '
                      'Please assist the client manually using available resources.',
            'intent_summary': intent.summary,
            'keywords': intent.keywords,
            'priority': intent.priority,
            'suggestions': []
        }
        
        # Add manual action suggestions based on intent
        if intent.requires_ticket_lookup:
            fallback_data['suggestions'].append(
                'Manually search for tickets in HaloPSA using the client phone number or name'
            )
        
        if intent.requires_knowledge:
            fallback_data['suggestions'].append(
                f"Search Confluence manually for: {', '.join(intent.keywords)}"
            )
        
        insight = InsightData(
            type='general',
            timestamp=datetime.utcnow().isoformat(),
            data=fallback_data,
            session_id=context.session_id
        )
        
        context.add_insight(insight)
        
        # Create a mock response for publishing
        mock_response = SubAgentResponse(
            agent_name='supervisor-agent',
            request_id=str(uuid.uuid4()),
            timestamp=datetime.utcnow().isoformat(),
            success=True,
            data=fallback_data,
            metadata={'fallback': True}
        )
        
        await self._publish_insight(insight, mock_response)
        
        self.logger.warning(
            f"All sub-agents failed for session {context.session_id}, sent fallback guidance"
        )
    
    async def _send_insight(
        self,
        context: AgentContext,
        response: SubAgentResponse
    ) -> None:
        """
        Send insight to Web App via Insights Publisher Lambda
        
        Args:
            context: Current agent context
            response: Sub-agent response
        """
        # Determine insight type based on agent
        insight_type = 'general'
        if 'service-desk' in response.agent_name or 'ticket' in response.agent_name:
            insight_type = 'ticket'
        elif 'knowledge' in response.agent_name:
            insight_type = 'knowledge'
        
        insight = InsightData(
            type=insight_type,
            timestamp=datetime.utcnow().isoformat(),
            data=response.data or {},
            session_id=context.session_id
        )
        
        context.add_insight(insight)
        
        # Send to Insights Publisher Lambda
        await self._publish_insight(insight, response)
        
        self.logger.info(
            f"Created and published {insight_type} insight for session {context.session_id}"
        )
    
    async def _publish_insight(
        self,
        insight: InsightData,
        response: SubAgentResponse
    ) -> None:
        """
        Publish insight to Insights Publisher Lambda
        
        Args:
            insight: Insight data to publish
            response: Sub-agent response
        """
        import boto3
        import os
        
        insights_publisher_function = os.environ.get('INSIGHTS_PUBLISHER_FUNCTION_NAME')
        
        if not insights_publisher_function:
            self.logger.warning("INSIGHTS_PUBLISHER_FUNCTION_NAME not configured, skipping insight publishing")
            return
        
        try:
            lambda_client = boto3.client('lambda')
            
            # Prepare payload for Insights Publisher
            payload = {
                'agentName': response.agent_name,
                'requestId': response.request_id,
                'timestamp': response.timestamp,
                'success': response.success,
                'data': response.data,
                'error': response.error,
                'metadata': {
                    **response.metadata,
                    'sessionId': insight.session_id
                },
                'sessionId': insight.session_id
            }
            
            # Invoke Insights Publisher asynchronously
            lambda_client.invoke(
                FunctionName=insights_publisher_function,
                InvocationType='Event',  # Async invocation
                Payload=json.dumps(payload).encode('utf-8')
            )
            
            self.logger.debug(f"Published insight to Insights Publisher for session {insight.session_id}")
            
        except Exception as e:
            self.logger.error(f"Failed to publish insight: {e}", exc_info=True)
            # Don't raise - insight publishing is best-effort
    
    async def _send_error_insight(
        self,
        context: AgentContext,
        response: SubAgentResponse
    ) -> None:
        """
        Send error notification to Web App with fallback message
        
        Args:
            context: Current agent context
            response: Failed sub-agent response
        """
        error_message = response.error.get('message', 'Unknown error') if response.error else 'Unknown error'
        error_code = response.error.get('code', 'UNKNOWN') if response.error else 'UNKNOWN'
        
        # Generate user-friendly error message based on error code
        user_message = self._generate_fallback_message(response.agent_name, error_code, error_message)
        
        insight = InsightData(
            type='error',
            timestamp=datetime.utcnow().isoformat(),
            data={
                'agent': response.agent_name,
                'error_code': error_code,
                'error': error_message,
                'message': user_message,
                'retry_count': response.metadata.get('retry_count', 0),
                'is_temporary': self._is_temporary_error(error_code)
            },
            session_id=context.session_id
        )
        
        context.add_insight(insight)
        
        # Publish error insight to Web App
        await self._publish_insight(insight, response)
        
        self.logger.warning(
            f"Sub-agent {response.agent_name} failed with {error_code}: {error_message} "
            f"(retries: {response.metadata.get('retry_count', 0)})"
        )
    
    def _generate_fallback_message(
        self,
        agent_name: str,
        error_code: str,
        error_message: str
    ) -> str:
        """
        Generate user-friendly fallback message based on error
        
        Args:
            agent_name: Name of the failed agent
            error_code: Error code
            error_message: Technical error message
            
        Returns:
            User-friendly message
        """
        # Map agent names to user-friendly names
        agent_display_names = {
            'service-desk-agent': 'ticket system',
            'knowledgebase-agent': 'knowledge base'
        }
        
        display_name = agent_display_names.get(agent_name, agent_name)
        
        # Generate message based on error code
        if error_code == 'TIMEOUT':
            return f"The {display_name} is taking longer than expected to respond. Please try again in a moment."
        
        elif error_code == 'AGENT_NOT_FOUND':
            return f"The {display_name} service is not configured. Please contact your administrator."
        
        elif error_code in ['MCP_SERVER_UNAVAILABLE', 'CONNECTION_ERROR']:
            return f"The {display_name} is temporarily unavailable. You can continue assisting the client manually."
        
        elif error_code == 'RATE_LIMIT':
            return f"The {display_name} is experiencing high traffic. Please try again in a few seconds."
        
        elif error_code in ['ThrottlingException', 'TooManyRequestsException']:
            return f"Too many requests to the {display_name}. Please wait a moment before trying again."
        
        elif error_code == 'MCP_SERVER_TIMEOUT':
            return f"The {display_name} connection timed out. The service may be slow or unavailable."
        
        elif error_code == 'AUTHENTICATION_ERROR':
            return f"Unable to authenticate with the {display_name}. Please contact your administrator."
        
        elif error_code == 'NO_RESULTS':
            return f"No information found in the {display_name} for this query."
        
        else:
            return f"Unable to retrieve information from the {display_name} at this time. You can continue assisting the client manually."
    
    def _is_temporary_error(self, error_code: str) -> bool:
        """
        Check if an error is temporary and might succeed on retry
        
        Args:
            error_code: Error code
            
        Returns:
            True if error is temporary
        """
        temporary_errors = [
            'TIMEOUT',
            'MCP_SERVER_UNAVAILABLE',
            'CONNECTION_ERROR',
            'RATE_LIMIT',
            'ThrottlingException',
            'TooManyRequestsException',
            'ServiceUnavailable',
            'MCP_SERVER_TIMEOUT',
            'TEMPORARY_ERROR'
        ]
        
        return error_code in temporary_errors
    
    async def start_session(
        self,
        session_id: str,
        client_phone: str,
        operator_id: str
    ) -> AgentContext:
        """
        Start a new call session
        
        Args:
            session_id: Unique session identifier
            client_phone: Client phone number
            operator_id: Operator identifier
        
        Returns:
            New agent context
        """
        self.logger.info(
            f"Starting new session {session_id} for client {client_phone}"
        )
        
        # Create initial context
        context = AgentContext(
            session_id=session_id,
            client_phone=client_phone,
            operator_id=operator_id,
            start_time=datetime.utcnow().isoformat()
        )
        
        # Create memory session
        await self.memory_client.create_session(session_id, context)
        
        # Load long-term memory for client if available
        long_term_data = await self.memory_client.get_long_term(client_phone)
        if long_term_data:
            self.logger.info(f"Loaded long-term memory for client {client_phone}")
            # TODO: Use long-term data to enrich context
        
        return context
    
    async def end_session(self, context: AgentContext) -> None:
        """
        End a call session and persist to long-term memory
        
        Args:
            context: Agent context to finalize
        """
        self.logger.info(f"Ending session {context.session_id}")
        
        # Prepare long-term memory data
        if context.client_phone:
            long_term_data = {
                'last_call_time': datetime.utcnow().isoformat(),
                'session_id': context.session_id,
                'issues_discussed': context.mentioned_issues,
                'topics': context.active_topics,
                'intent_summary': context.current_intent.summary if context.current_intent else '',
                'tickets_accessed': [
                    response.data.get('ticket_id')
                    for response in context.sub_agent_responses
                    if response.success and response.data and 'ticket_id' in response.data
                ],
                'knowledge_articles_viewed': [
                    response.data.get('article_id')
                    for response in context.sub_agent_responses
                    if response.success and response.data and 'article_id' in response.data
                ]
            }
            
            # Store in long-term memory
            await self.memory_client.store_long_term(
                context.client_phone,
                long_term_data
            )
        
        # Keep session memory for retention period (will be cleaned up automatically)
        self.logger.info(
            f"Session {context.session_id} ended. "
            f"Processed {len(context.recent_transcription)} transcription events, "
            f"made {len(context.sub_agent_requests)} sub-agent requests"
        )
