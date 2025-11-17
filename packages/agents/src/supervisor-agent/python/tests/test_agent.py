"""
Tests for Supervisor Agent core logic
"""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime

from supervisor_agent.agent import SupervisorAgent
from supervisor_agent.config import SupervisorAgentConfig, AgentCoreConfig
from supervisor_agent.models import (
    TranscriptionEvent,
    AgentContext,
    Intent,
    SubAgentResponse
)


@pytest.fixture
def config():
    """Create test configuration"""
    return SupervisorAgentConfig(
        agent_name="test-supervisor",
        agent_version="1.0.0",
        agentcore=AgentCoreConfig(
            memory_endpoint="https://memory.test.com",
            gateway_endpoint="https://gateway.test.com",
            identity_endpoint="https://identity.test.com",
            runtime_endpoint="https://runtime.test.com",
            region="us-east-1"
        ),
        log_level="DEBUG"
    )


@pytest.fixture
def sub_agents_config():
    """Create test sub-agents configuration"""
    return {
        "sub_agents": [
            {
                "name": "service-desk-agent",
                "type": "specialized",
                "capabilities": ["query_by_phone"],
                "enabled": True
            },
            {
                "name": "knowledgebase-agent",
                "type": "specialized",
                "capabilities": ["search"],
                "enabled": True
            }
        ]
    }


@pytest.fixture
def agent(config, sub_agents_config):
    """Create test agent instance"""
    with patch('supervisor_agent.agent.AgentCoreMemoryClient'), \
         patch('supervisor_agent.agent.SubAgentClient'), \
         patch('supervisor_agent.agent.IntentAnalyzer'):
        return SupervisorAgent(config, sub_agents_config)


@pytest.mark.asyncio
async def test_start_session(agent):
    """Test starting a new session"""
    agent.memory_client.create_session = AsyncMock(return_value=True)
    agent.memory_client.get_long_term = AsyncMock(return_value=None)
    
    context = await agent.start_session(
        session_id="test-session",
        client_phone="+1234567890",
        operator_id="operator-1"
    )
    
    assert context.session_id == "test-session"
    assert context.client_phone == "+1234567890"
    assert context.operator_id == "operator-1"
    assert context.start_time is not None
    
    agent.memory_client.create_session.assert_called_once()


@pytest.mark.asyncio
async def test_process_transcription_partial(agent):
    """Test processing partial transcription (should skip intent analysis)"""
    event = TranscriptionEvent(
        session_id="test-session",
        timestamp=datetime.utcnow().timestamp(),
        speaker="CLIENT",
        text="I have a prob",
        is_partial=True,
        confidence=0.85
    )
    
    context = AgentContext(
        session_id="test-session",
        start_time=datetime.utcnow().isoformat()
    )
    
    result = await agent.process_transcription(event, context)
    
    # Should add transcription but not analyze intent
    assert len(result.recent_transcription) == 1
    assert result.current_intent is None


@pytest.mark.asyncio
async def test_process_transcription_client_speech(agent):
    """Test processing complete client transcription"""
    agent.memory_client.update_context = AsyncMock(return_value=True)
    agent.intent_analyzer.analyze = AsyncMock(return_value=Intent(
        requires_ticket_lookup=True,
        requires_knowledge=False,
        keywords=["laptop", "problem"],
        summary="Client has laptop issue",
        priority="medium"
    ))
    agent.sub_agent_client.get_agent_for_capability = MagicMock(return_value="service-desk-agent")
    agent.sub_agent_client.invoke_multiple = AsyncMock(return_value=[
        SubAgentResponse(
            agent_name="service-desk-agent",
            request_id="req-1",
            timestamp=datetime.utcnow().isoformat(),
            success=True,
            data={"tickets": []},
            metadata={}
        )
    ])
    
    event = TranscriptionEvent(
        session_id="test-session",
        timestamp=datetime.utcnow().timestamp(),
        speaker="CLIENT",
        text="I have a problem with my laptop",
        is_partial=False,
        confidence=0.95
    )
    
    context = AgentContext(
        session_id="test-session",
        client_phone="+1234567890",
        start_time=datetime.utcnow().isoformat()
    )
    
    result = await agent.process_transcription(event, context)
    
    # Should analyze intent and delegate to sub-agent
    assert result.current_intent is not None
    assert result.current_intent.requires_ticket_lookup is True
    assert "laptop" in result.current_intent.keywords
    assert len(result.sub_agent_requests) > 0
    assert len(result.sub_agent_responses) > 0


@pytest.mark.asyncio
async def test_process_transcription_operator_speech(agent):
    """Test processing operator transcription (should not analyze intent)"""
    agent.memory_client.update_context = AsyncMock(return_value=True)
    
    event = TranscriptionEvent(
        session_id="test-session",
        timestamp=datetime.utcnow().timestamp(),
        speaker="OPERATOR",
        text="Let me check that for you",
        is_partial=False,
        confidence=0.95
    )
    
    context = AgentContext(
        session_id="test-session",
        start_time=datetime.utcnow().isoformat()
    )
    
    result = await agent.process_transcription(event, context)
    
    # Should add transcription but not analyze intent for operator speech
    assert len(result.recent_transcription) == 1
    # Intent should remain None since we don't analyze operator speech
    assert result.current_intent is None


@pytest.mark.asyncio
async def test_end_session(agent):
    """Test ending a session"""
    agent.memory_client.store_long_term = AsyncMock(return_value=True)
    
    context = AgentContext(
        session_id="test-session",
        client_phone="+1234567890",
        start_time=datetime.utcnow().isoformat()
    )
    context.current_intent = Intent(
        requires_ticket_lookup=True,
        requires_knowledge=False,
        keywords=["laptop"],
        summary="Laptop issue",
        priority="medium"
    )
    
    await agent.end_session(context)
    
    # Should store long-term memory
    agent.memory_client.store_long_term.assert_called_once()
    call_args = agent.memory_client.store_long_term.call_args
    assert call_args[0][0] == "+1234567890"  # client_phone
    assert "last_call_time" in call_args[0][1]  # data


@pytest.mark.asyncio
async def test_delegate_to_sub_agents_ticket_lookup(agent):
    """Test delegation to ticket lookup agent"""
    agent.sub_agent_client.get_agent_for_capability = MagicMock(return_value="service-desk-agent")
    agent.sub_agent_client.invoke_multiple = AsyncMock(return_value=[
        SubAgentResponse(
            agent_name="service-desk-agent",
            request_id="req-1",
            timestamp=datetime.utcnow().isoformat(),
            success=True,
            data={"tickets": [{"ticket_id": "TICKET-123"}]},
            metadata={}
        )
    ])
    
    context = AgentContext(
        session_id="test-session",
        client_phone="+1234567890",
        start_time=datetime.utcnow().isoformat()
    )
    
    intent = Intent(
        requires_ticket_lookup=True,
        requires_knowledge=False,
        keywords=["laptop"],
        summary="Laptop issue",
        priority="medium"
    )
    
    await agent._delegate_to_sub_agents(context, intent)
    
    # Should have made a request to service desk agent
    assert len(context.sub_agent_requests) == 1
    assert context.sub_agent_requests[0].agent_name == "service-desk-agent"
    assert context.sub_agent_requests[0].action == "query_by_phone"
    
    # Should have received a response
    assert len(context.sub_agent_responses) == 1
    assert context.sub_agent_responses[0].success is True


@pytest.mark.asyncio
async def test_delegate_to_sub_agents_knowledge_search(agent):
    """Test delegation to knowledge base agent"""
    agent.sub_agent_client.get_agent_for_capability = MagicMock(return_value="knowledgebase-agent")
    agent.sub_agent_client.invoke_multiple = AsyncMock(return_value=[
        SubAgentResponse(
            agent_name="knowledgebase-agent",
            request_id="req-1",
            timestamp=datetime.utcnow().isoformat(),
            success=True,
            data={"articles": []},
            metadata={}
        )
    ])
    
    context = AgentContext(
        session_id="test-session",
        start_time=datetime.utcnow().isoformat()
    )
    
    intent = Intent(
        requires_ticket_lookup=False,
        requires_knowledge=True,
        keywords=["laptop", "setup"],
        summary="How to setup laptop",
        priority="medium"
    )
    
    await agent._delegate_to_sub_agents(context, intent)
    
    # Should have made a request to knowledge base agent
    assert len(context.sub_agent_requests) == 1
    assert context.sub_agent_requests[0].agent_name == "knowledgebase-agent"
    assert context.sub_agent_requests[0].action == "search"
    
    # Should have received a response
    assert len(context.sub_agent_responses) == 1


@pytest.mark.asyncio
async def test_delegate_handles_sub_agent_failure(agent):
    """Test handling of sub-agent failures with graceful degradation"""
    agent.sub_agent_client.get_agent_for_capability = MagicMock(return_value="service-desk-agent")
    agent.sub_agent_client.invoke_multiple = AsyncMock(return_value=[
        SubAgentResponse(
            agent_name="service-desk-agent",
            request_id="req-1",
            timestamp=datetime.utcnow().isoformat(),
            success=False,
            error={"code": "TIMEOUT", "message": "Request timed out"},
            metadata={}
        )
    ])
    
    context = AgentContext(
        session_id="test-session",
        client_phone="+1234567890",
        start_time=datetime.utcnow().isoformat()
    )
    
    intent = Intent(
        requires_ticket_lookup=True,
        requires_knowledge=False,
        keywords=["laptop"],
        summary="Laptop issue",
        priority="medium"
    )
    
    await agent._delegate_to_sub_agents(context, intent)
    
    # Should have recorded the failure
    assert len(context.sub_agent_responses) == 1
    assert context.sub_agent_responses[0].success is False
    
    # Should have created two insights: one error insight and one general fallback
    assert len(context.insights_sent) == 2
    assert context.insights_sent[0].type == "error"
    assert "ticket system" in context.insights_sent[0].data["message"]
    assert context.insights_sent[0].data["is_temporary"] is True
    
    # Second insight should be general fallback guidance
    assert context.insights_sent[1].type == "general"
    assert "unavailable" in context.insights_sent[1].data["message"]
    assert "suggestions" in context.insights_sent[1].data
