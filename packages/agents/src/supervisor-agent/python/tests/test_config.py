"""
Tests for configuration models
"""

import pytest
from supervisor_agent.config import (
    SupervisorAgentConfig,
    AgentCoreConfig,
    MemoryConfig,
)


def test_agentcore_config():
    """Test AgentCore configuration"""
    config = AgentCoreConfig(
        memory_endpoint="https://memory.example.com",
        gateway_endpoint="https://gateway.example.com",
        identity_endpoint="https://identity.example.com",
        runtime_endpoint="https://runtime.example.com",
        region="us-east-1",
    )
    
    assert config.memory_endpoint == "https://memory.example.com"
    assert config.gateway_endpoint == "https://gateway.example.com"
    assert config.region == "us-east-1"


def test_memory_config_defaults():
    """Test Memory configuration defaults"""
    config = MemoryConfig()
    
    assert config.short_term_retention_seconds == 3600
    assert config.long_term_retention_days == 90
    assert config.max_context_messages == 50


def test_supervisor_agent_config():
    """Test Supervisor Agent configuration"""
    config = SupervisorAgentConfig(
        agent_name="test-agent",
        agent_version="1.0.0",
        agentcore=AgentCoreConfig(
            memory_endpoint="https://memory.example.com",
            gateway_endpoint="https://gateway.example.com",
            identity_endpoint="https://identity.example.com",
            runtime_endpoint="https://runtime.example.com",
        ),
        log_level="DEBUG",
    )
    
    assert config.agent_name == "test-agent"
    assert config.log_level == "DEBUG"
    assert config.agentcore.memory_endpoint == "https://memory.example.com"
    assert config.max_sub_agent_retries == 3
