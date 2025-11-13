"""
Tests for data models
"""

import pytest
from supervisor_agent.models import (
    TranscriptionEvent,
    Intent,
    AgentContext,
    SubAgentRequest,
    SubAgentResponse,
    InsightData,
)


def test_transcription_event():
    """Test TranscriptionEvent model"""
    event = TranscriptionEvent(
        session_id="session-123",
        timestamp=1234567890.0,
        speaker="CLIENT",
        text="I have a problem with my laptop",
        is_partial=False,
        confidence=0.95,
        sentiment="NEUTRAL",
    )
    
    assert event.session_id == "session-123"
    assert event.speaker == "CLIENT"
    assert event.text == "I have a problem with my laptop"
    assert event.confidence == 0.95


def test_intent():
    """Test Intent model"""
    intent = Intent(
        requires_ticket_lookup=True,
        requires_knowledge=True,
        keywords=["laptop", "problem"],
        summary="Client has a laptop issue",
        priority="medium",
    )
    
    assert intent.requires_ticket_lookup is True
    assert intent.requires_knowledge is True
    assert "laptop" in intent.keywords
    assert intent.priority == "medium"


def test_agent_context():
    """Test AgentContext model"""
    context = AgentContext(
        session_id="session-123",
        client_phone="+1234567890",
        operator_id="operator-456",
        start_time="2024-01-01T00:00:00Z",
    )
    
    assert context.session_id == "session-123"
    assert context.client_phone == "+1234567890"
    assert len(context.recent_transcription) == 0
    assert len(context.active_topics) == 0


def test_agent_context_add_transcription():
    """Test adding transcription to context"""
    context = AgentContext(
        session_id="session-123",
        start_time="2024-01-01T00:00:00Z",
    )
    
    event = TranscriptionEvent(
        session_id="session-123",
        timestamp=1234567890.0,
        speaker="CLIENT",
        text="Test message",
        is_partial=False,
        confidence=0.95,
    )
    
    context.add_transcription(event, max_messages=50)
    
    assert len(context.recent_transcription) == 1
    assert context.recent_transcription[0].text == "Test message"


def test_agent_context_max_messages():
    """Test context respects max messages limit"""
    context = AgentContext(
        session_id="session-123",
        start_time="2024-01-01T00:00:00Z",
    )
    
    # Add more than max messages
    for i in range(60):
        event = TranscriptionEvent(
            session_id="session-123",
            timestamp=1234567890.0 + i,
            speaker="CLIENT",
            text=f"Message {i}",
            is_partial=False,
            confidence=0.95,
        )
        context.add_transcription(event, max_messages=50)
    
    # Should only keep the last 50
    assert len(context.recent_transcription) == 50
    assert context.recent_transcription[-1].text == "Message 59"


def test_sub_agent_request():
    """Test SubAgentRequest model"""
    request = SubAgentRequest(
        agent_name="service-desk-agent",
        action="query_by_phone",
        parameters={"phone_number": "+1234567890"},
        context={"session_id": "session-123"},
        timeout_seconds=30,
    )
    
    assert request.agent_name == "service-desk-agent"
    assert request.action == "query_by_phone"
    assert request.parameters["phone_number"] == "+1234567890"


def test_sub_agent_response():
    """Test SubAgentResponse model"""
    response = SubAgentResponse(
        agent_name="service-desk-agent",
        request_id="req-123",
        timestamp="2024-01-01T00:00:00Z",
        success=True,
        data={"tickets": []},
        metadata={"execution_time": 1.5},
    )
    
    assert response.agent_name == "service-desk-agent"
    assert response.success is True
    assert response.data["tickets"] == []


def test_insight_data():
    """Test InsightData model"""
    insight = InsightData(
        type="ticket",
        timestamp="2024-01-01T00:00:00Z",
        data={"ticket_id": "TICKET-123"},
        session_id="session-123",
    )
    
    assert insight.type == "ticket"
    assert insight.session_id == "session-123"
    assert insight.data["ticket_id"] == "TICKET-123"
