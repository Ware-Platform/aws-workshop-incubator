"""
Configuration for Knowledgebase Agent
"""

import json
import os
from typing import Optional
from pydantic import BaseModel, Field


class AgentCoreConfig(BaseModel):
    """AgentCore service configuration"""
    
    gateway_endpoint: str = Field(
        description="AgentCore Gateway service endpoint"
    )
    identity_endpoint: str = Field(
        description="AgentCore Identity service endpoint"
    )
    runtime_endpoint: str = Field(
        description="AgentCore Runtime service endpoint"
    )
    region: str = Field(
        default="us-east-1",
        description="AWS region for AgentCore services"
    )


class ConfluenceConfig(BaseModel):
    """Confluence MCP server configuration"""
    
    mcp_server_name: str = Field(
        default="confluence-mcp-server",
        description="Name of the Confluence MCP server registered in AgentCore Gateway"
    )
    timeout_seconds: int = Field(
        default=30,
        description="Timeout for Confluence API calls in seconds"
    )
    max_retries: int = Field(
        default=3,
        description="Maximum number of retries for failed API calls"
    )
    rate_limit_per_second: int = Field(
        default=10,
        description="Maximum API calls per second"
    )
    max_results: int = Field(
        default=5,
        description="Maximum number of articles to return"
    )


class KnowledgebaseAgentConfig(BaseModel):
    """Main configuration for Knowledgebase Agent"""
    
    agent_name: str = Field(
        default="knowledgebase-agent",
        description="Name of the knowledgebase agent"
    )
    agent_version: str = Field(
        default="1.0.0",
        description="Version of the knowledgebase agent"
    )
    
    agentcore: AgentCoreConfig = Field(
        description="AgentCore service configuration"
    )
    
    confluence: ConfluenceConfig = Field(
        default_factory=ConfluenceConfig,
        description="Confluence configuration"
    )
    
    log_level: str = Field(
        default="INFO",
        description="Logging level (DEBUG, INFO, WARNING, ERROR)"
    )
    
    response_timeout_seconds: int = Field(
        default=30,
        description="Timeout for agent responses in seconds"
    )

    @classmethod
    def from_file(cls, config_path: str) -> "KnowledgebaseAgentConfig":
        """
        Load configuration from JSON file with environment variable substitution
        
        Args:
            config_path: Path to configuration file
            
        Returns:
            KnowledgebaseAgentConfig instance
        """
        with open(config_path, 'r') as f:
            config_data = json.load(f)
        
        # Substitute environment variables
        config_str = json.dumps(config_data)
        for key, value in os.environ.items():
            config_str = config_str.replace(f"${{{key}}}", value)
        
        config_data = json.loads(config_str)
        return cls(**config_data)

    class Config:
        """Pydantic configuration"""
        json_schema_extra = {
            "example": {
                "agent_name": "knowledgebase-agent",
                "agent_version": "1.0.0",
                "agentcore": {
                    "gateway_endpoint": "https://gateway.agentcore.us-east-1.amazonaws.com",
                    "identity_endpoint": "https://identity.agentcore.us-east-1.amazonaws.com",
                    "runtime_endpoint": "https://runtime.agentcore.us-east-1.amazonaws.com",
                    "region": "us-east-1"
                },
                "confluence": {
                    "mcp_server_name": "confluence-mcp-server",
                    "timeout_seconds": 30,
                    "max_retries": 3,
                    "rate_limit_per_second": 10,
                    "max_results": 5
                },
                "log_level": "INFO",
                "response_timeout_seconds": 30
            }
        }
