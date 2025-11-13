"""
Supervisor Agent for AgentCore Service Desk System

Primary orchestration agent that processes transcription events,
analyzes client intent, and delegates to specialized sub-agents.
"""

__version__ = "1.0.0"

from .agent import SupervisorAgent
from .config import SupervisorAgentConfig
from .models import (
    TranscriptionEvent,
    Intent,
    SubAgentRequest,
    SubAgentResponse,
    InsightData,
    AgentContext
)
from .memory_client import AgentCoreMemoryClient
from .sub_agent_client import SubAgentClient
from .intent_analyzer import IntentAnalyzer

__all__ = [
    "SupervisorAgent",
    "SupervisorAgentConfig",
    "TranscriptionEvent",
    "Intent",
    "SubAgentRequest",
    "SubAgentResponse",
    "InsightData",
    "AgentContext",
    "AgentCoreMemoryClient",
    "SubAgentClient",
    "IntentAnalyzer"
]
