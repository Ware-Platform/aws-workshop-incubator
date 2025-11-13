"""
Data models for Supervisor Agent
"""

from typing import Optional, Literal, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field


class TranscriptionEvent(BaseModel):
    """Transcription event from Amazon Transcribe"""
    
    session_id: str = Field(description="Call session identifier")
    timestamp: float = Field(description="Unix timestamp of the event")
    speaker: Literal["CLIENT", "OPERATOR"] = Field(description="Speaker identification")
    text: str = Field(description="Transcribed text")
    is_partial: bool = Field(default=False, description="Whether this is a partial transcription")
    confidence: float = Field(ge=0.0, le=1.0, description="Transcription confidence score")
    sentiment: Optional[Literal["POSITIVE", "NEGATIVE", "NEUTRAL"]] = Field(
        default=None,
        description="Detected sentiment"
    )


class Intent(BaseModel):
    """Analyzed intent from transcription"""
    
    requires_ticket_lookup: bool = Field(
        default=False,
        description="Whether ticket lookup is needed"
    )
    requires_knowledge: bool = Field(
        default=False,
        description="Whether knowledge base search is needed"
    )
    keywords: List[str] = Field(
        default_factory=list,
        description="Extracted keywords from transcription"
    )
    summary: str = Field(
        default="",
        description="Brief summary of the client's issue"
    )
    priority: Literal["low", "medium", "high", "critical"] = Field(
        default="medium",
        description="Estimated priority of the issue"
    )
    client_phone: Optional[str] = Field(
        default=None,
        description="Client phone number if mentioned"
    )


class SubAgentRequest(BaseModel):
    """Request to a sub-agent"""
    
    agent_name: str = Field(description="Name of the sub-agent")
    action: str = Field(description="Action to perform")
    parameters: Dict[str, Any] = Field(
        default_factory=dict,
        description="Parameters for the action"
    )
    context: Dict[str, Any] = Field(
        default_factory=dict,
        description="Additional context from memory"
    )
    timeout_seconds: int = Field(
        default=30,
        description="Timeout for the request"
    )


class SubAgentResponse(BaseModel):
    """Response from a sub-agent"""
    
    agent_name: str = Field(description="Name of the sub-agent")
    request_id: str = Field(description="Unique request identifier")
    timestamp: str = Field(description="ISO 8601 timestamp")
    success: bool = Field(description="Whether the request succeeded")
    data: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Response data"
    )
    error: Optional[Dict[str, str]] = Field(
        default=None,
        description="Error information if failed"
    )
    metadata: Dict[str, Any] = Field(
        default_factory=dict,
        description="Additional metadata"
    )


class InsightData(BaseModel):
    """Insight to send to Web App"""
    
    type: Literal["ticket", "knowledge", "general", "error"] = Field(
        description="Type of insight"
    )
    timestamp: str = Field(description="ISO 8601 timestamp")
    data: Dict[str, Any] = Field(description="Insight data")
    session_id: str = Field(description="Call session identifier")


class AgentContext(BaseModel):
    """Agent context stored in AgentCore Memory"""
    
    session_id: str = Field(description="Call session identifier")
    client_phone: Optional[str] = Field(
        default=None,
        description="Client phone number"
    )
    operator_id: Optional[str] = Field(
        default=None,
        description="Operator identifier"
    )
    start_time: str = Field(description="Session start time (ISO 8601)")
    
    # Short-term memory
    recent_transcription: List[TranscriptionEvent] = Field(
        default_factory=list,
        description="Recent transcription events"
    )
    current_intent: Optional[Intent] = Field(
        default=None,
        description="Current analyzed intent"
    )
    active_topics: List[str] = Field(
        default_factory=list,
        description="Active conversation topics"
    )
    mentioned_issues: List[str] = Field(
        default_factory=list,
        description="Issues mentioned in the call"
    )
    
    # Sub-agent interaction history
    sub_agent_requests: List[SubAgentRequest] = Field(
        default_factory=list,
        description="History of sub-agent requests"
    )
    sub_agent_responses: List[SubAgentResponse] = Field(
        default_factory=list,
        description="History of sub-agent responses"
    )
    
    # Insights sent to Web App
    insights_sent: List[InsightData] = Field(
        default_factory=list,
        description="Insights sent to the Web App"
    )
    
    def add_transcription(self, event: TranscriptionEvent, max_messages: int = 50):
        """Add transcription event to context"""
        self.recent_transcription.append(event)
        # Keep only the most recent messages
        if len(self.recent_transcription) > max_messages:
            self.recent_transcription = self.recent_transcription[-max_messages:]
    
    def add_sub_agent_request(self, request: SubAgentRequest):
        """Add sub-agent request to history"""
        self.sub_agent_requests.append(request)
    
    def add_sub_agent_response(self, response: SubAgentResponse):
        """Add sub-agent response to history"""
        self.sub_agent_responses.append(response)
    
    def add_insight(self, insight: InsightData):
        """Add insight to history"""
        self.insights_sent.append(insight)
