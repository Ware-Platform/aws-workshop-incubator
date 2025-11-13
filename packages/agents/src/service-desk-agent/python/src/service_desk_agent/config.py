"""
Configuration for Service Desk Agent
"""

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


class HaloPSAConfig(BaseModel):
    """HaloPSA MCP server configuration"""
    
    mcp_server_name: str = Field(
        default="halopsa-mcp-server",
        description="Name of the HaloPSA MCP server registered in AgentCore Gateway"
    )
    timeout_seconds: int = Field(
        default=30,
        description="Timeout for HaloPSA API calls in seconds"
    )
    max_retries: int = Field(
        default=3,
        description="Maximum number of retries for failed API calls"
    )
    rate_limit_per_second: int = Field(
        default=10,
        description="Maximum API calls per second"
    )


class ServiceDeskAgentConfig(BaseModel):
    """Main configuration for Service Desk Agent"""
    
    agent_name: str = Field(
        default="service-desk-agent",
        description="Name of the service desk agent"
    )
    agent_version: str = Field(
        default="1.0.0",
        description="Version of the service desk agent"
    )
    
    agentcore: AgentCoreConfig = Field(
        description="AgentCore service configuration"
    )
    
    halopsa: HaloPSAConfig = Field(
        default_factory=HaloPSAConfig,
        description="HaloPSA configuration"
    )
    
    log_level: str = Field(
        default="INFO",
        description="Logging level (DEBUG, INFO, WARNING, ERROR)"
    )
    
    response_timeout_seconds: int = Field(
        default=30,
        description="Timeout for agent responses in seconds"
    )

    class Config:
        """Pydantic configuration"""
        json_schema_extra = {
            "example": {
                "agent_name": "service-desk-agent",
                "agent_version": "1.0.0",
                "agentcore": {
                    "gateway_endpoint": "https://gateway.agentcore.us-east-1.amazonaws.com",
                    "identity_endpoint": "https://identity.agentcore.us-east-1.amazonaws.com",
                    "runtime_endpoint": "https://runtime.agentcore.us-east-1.amazonaws.com",
                    "region": "us-east-1"
                },
                "halopsa": {
                    "mcp_server_name": "halopsa-mcp-server",
                    "timeout_seconds": 30,
                    "max_retries": 3,
                    "rate_limit_per_second": 10
                },
                "log_level": "INFO",
                "response_timeout_seconds": 30
            }
        }
