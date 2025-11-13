"""
Supervisor Agent implementation

Main orchestration agent that processes transcription events,
analyzes intent, and delegates to specialized sub-agents.
"""

from typing import Optional, Dict, Any, List
import logging
from datetime import datetime
import json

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
        Delegate tasks to sub-agents based on analyzed intent
        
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
        
        # Execute requests in parallel
        if requests:
            # Store requests in context
            for request in requests:
                context.add_sub_agent_request(request)
            
            # Invoke sub-agents
            responses = await self.sub_agent_client.invoke_multiple(requests)
            
            # Process responses
            for response in responses:
                context.add_sub_agent_response(response)
                
                if response.success:
                    # Create insight for Web App
                    await self._send_insight(context, response)
                else:
                    # Send error notification
                    await self._send_error_insight(context, response)
    
    async def _send_insight(
        self,
        context: AgentContext,
        response: SubAgentResponse
    ) -> None:
        """
        Send insight to Web App via WebSocket
        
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
        
        # TODO: Send to WebSocket API (will be implemented in integration task)
        self.logger.info(
            f"Created {insight_type} insight for session {context.session_id}"
        )
    
    async def _send_error_insight(
        self,
        context: AgentContext,
        response: SubAgentResponse
    ) -> None:
        """
        Send error notification to Web App
        
        Args:
            context: Current agent context
            response: Failed sub-agent response
        """
        error_message = response.error.get('message', 'Unknown error') if response.error else 'Unknown error'
        
        insight = InsightData(
            type='error',
            timestamp=datetime.utcnow().isoformat(),
            data={
                'agent': response.agent_name,
                'error': error_message,
                'message': f"Unable to retrieve information from {response.agent_name}"
            },
            session_id=context.session_id
        )
        
        context.add_insight(insight)
        
        self.logger.warning(
            f"Sub-agent {response.agent_name} failed: {error_message}"
        )
    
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
