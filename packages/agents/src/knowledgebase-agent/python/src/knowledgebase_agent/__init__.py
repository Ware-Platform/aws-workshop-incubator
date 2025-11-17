"""
Knowledgebase Agent for AgentCore Service Desk System

Specialized agent that interfaces with Confluence MCP Server to retrieve
knowledge base articles.
"""

__version__ = "1.0.0"

from .agent import KnowledgebaseAgent
from .config import KnowledgebaseAgentConfig

__all__ = ["KnowledgebaseAgent", "KnowledgebaseAgentConfig"]
