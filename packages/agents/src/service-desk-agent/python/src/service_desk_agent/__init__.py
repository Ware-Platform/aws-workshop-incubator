"""
Service Desk Agent for AgentCore Service Desk System

Specialized agent that interfaces with HaloPSA MCP Server to retrieve
and manage support tickets.
"""

__version__ = "1.0.0"

from .agent import ServiceDeskAgent
from .config import ServiceDeskAgentConfig

__all__ = ["ServiceDeskAgent", "ServiceDeskAgentConfig"]
