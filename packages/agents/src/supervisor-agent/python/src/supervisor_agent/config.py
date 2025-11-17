"""
Configuration for Supervisor Agent
"""

from typing import Optional
from pydantic import BaseModel, Field


class AgentCoreConfig(BaseModel):
    """AgentCore service configuration"""
    
    memory_endpoint: str = Field(
        description="AgentCore Memory service endpoint"
    )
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


class MemoryConfig(BaseModel):
    """Memory configuration"""
    
    short_term_retention_seconds: int = Field(
        default=3600,
        description="Short-term memory retention in seconds (default: 1 hour)"
    )
    long_term_retention_days: int = Field(
        default=90,
        description="Long-term memory retention in days"
    )
    max_context_messages: int = Field(
        default=50,
        description="Maximum number of messages to keep in context"
    )


class ErrorHandlingConfig(BaseModel):
    """Error handling and retry configuration"""
    
    max_retries: int = Field(
        default=3,
        description="Maximum number of retries for failed operations"
    )
    base_backoff_seconds: float = Field(
        default=1.0,
        description="Base delay for exponential backoff in seconds"
    )
    max_backoff_seconds: float = Field(
        default=30.0,
        description="Maximum delay for exponential backoff in seconds"
    )
    enable_jitter: bool = Field(
        default=True,
        description="Add random jitter to backoff delays"
    )
    timeout_seconds: int = Field(
        default=30,
        description="Default timeout for operations in seconds"
    )
    enable_graceful_degradation: bool = Field(
        default=True,
        description="Enable graceful degradation when sub-agents fail"
    )


class SupervisorAgentConfig(BaseModel):
    """Main configuration for Supervisor Agent"""
    
    agent_name: str = Field(
        default="supervisor-agent",
        description="Name of the supervisor agent"
    )
    agent_version: str = Field(
        default="1.0.0",
        description="Version of the supervisor agent"
    )
    
    agentcore: AgentCoreConfig = Field(
        description="AgentCore service configuration"
    )
    
    memory: MemoryConfig = Field(
        default_factory=MemoryConfig,
        description="Memory configuration"
    )
    
    error_handling: ErrorHandlingConfig = Field(
        default_factory=ErrorHandlingConfig,
        description="Error handling and retry configuration"
    )
    
    websocket_endpoint: Optional[str] = Field(
        default=None,
        description="WebSocket API endpoint for sending insights to Web App"
    )
    
    log_level: str = Field(
        default="INFO",
        description="Logging level (DEBUG, INFO, WARNING, ERROR)"
    )
    
    intent_analysis_model: str = Field(
        default="anthropic.claude-3-sonnet-20240229-v1:0",
        description="Bedrock model ID for intent analysis"
    )
    
    max_sub_agent_retries: int = Field(
        default=3,
        description="Maximum number of retries for sub-agent calls (deprecated: use error_handling.max_retries)"
    )
    
    sub_agent_timeout_seconds: int = Field(
        default=30,
        description="Timeout for sub-agent calls in seconds (deprecated: use error_handling.timeout_seconds)"
    )

    class Config:
        """Pydantic configuration"""
        json_schema_extra = {
            "example": {
                "agent_name": "supervisor-agent",
                "agent_version": "1.0.0",
                "agentcore": {
                    "memory_endpoint": "https://memory.agentcore.us-east-1.amazonaws.com",
                    "gateway_endpoint": "https://gateway.agentcore.us-east-1.amazonaws.com",
                    "identity_endpoint": "https://identity.agentcore.us-east-1.amazonaws.com",
                    "runtime_endpoint": "https://runtime.agentcore.us-east-1.amazonaws.com",
                    "region": "us-east-1"
                },
                "memory": {
                    "short_term_retention_seconds": 3600,
                    "long_term_retention_days": 90,
                    "max_context_messages": 50
                },
                "websocket_endpoint": "wss://api.example.com/prod",
                "log_level": "INFO",
                "intent_analysis_model": "anthropic.claude-3-sonnet-20240229-v1:0",
                "max_sub_agent_retries": 3,
                "sub_agent_timeout_seconds": 30
            }
        }
