#!/usr/bin/env python3
"""
Local test script for Supervisor Agent
Simulates Lambda invocation without AWS infrastructure
"""

import json
import os
from datetime import datetime
from supervisor_agent.handler import lambda_handler

# Set up mock environment variables
os.environ.update({
    'AGENTCORE_MEMORY_ENDPOINT': 'https://mock-memory.example.com',
    'AGENTCORE_GATEWAY_ENDPOINT': 'https://mock-gateway.example.com',
    'AGENTCORE_IDENTITY_ENDPOINT': 'https://mock-identity.example.com',
    'AGENTCORE_RUNTIME_ENDPOINT': 'https://mock-runtime.example.com',
    'WEBSOCKET_API_ENDPOINT': 'wss://mock-websocket.example.com',
    'AWS_REGION': 'us-east-1',
    'LOG_LEVEL': 'DEBUG',
    'INTENT_ANALYSIS_MODEL': 'anthropic.claude-3-sonnet-20240229-v1:0',
})

def test_intent_analysis():
    """Test intent analysis directly"""
    print("\n" + "="*60)
    print("TEST: Intent Analysis")
    print("="*60)
    
    from supervisor_agent.intent_analyzer import IntentAnalyzer
    from supervisor_agent.config import SupervisorAgentConfig, AgentCoreConfig
    
    config = SupervisorAgentConfig(
        agentcore=AgentCoreConfig(
            memory_endpoint="https://test.com",
            gateway_endpoint="https://test.com",
            identity_endpoint="https://test.com",
            runtime_endpoint="https://test.com",
            region="us-east-1"
        )
    )
    
    analyzer = IntentAnalyzer(config)
    
    test_phrases = [
        "I have a problem with my laptop",
        "Where is my order?",
        "I need help with the software",
        "Can you check my ticket status?",
        "How do I reset my password?",
    ]
    
    for phrase in test_phrases:
        intent = analyzer.analyze_keywords(phrase)
        print(f"  '{phrase}'")
        print(f"    → Intent: {intent}")
        print()

if __name__ == '__main__':
    print("\n" + "="*60)
    print("SUPERVISOR AGENT - LOCAL TEST")
    print("="*60)
    print("\nNote: Lambda handler requires AWS services")
    print("Testing intent analysis only (no AWS required)\n")
    
    # Run intent analysis test (works without AWS)
    test_intent_analysis()
    
    print("\n" + "="*60)
    print("TEST COMPLETE")
    print("="*60)
    print("\nTo test Lambda handler:")
    print("  1. Deploy to AWS, or")
    print("  2. Use 'sam local invoke' with AWS SAM CLI, or")
    print("  3. Run unit tests: pytest tests/ -v")
    print("="*60)
