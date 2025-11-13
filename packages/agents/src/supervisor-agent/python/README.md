# Supervisor Agent

Primary orchestration agent for the AgentCore Service Desk System, built with the Strands framework.

## Overview

The Supervisor Agent processes real-time call transcriptions, analyzes client intent, and orchestrates specialized sub-agents to retrieve relevant information from external systems (HaloPSA, Confluence). It maintains conversation context using AWS AgentCore Memory and sends insights to the Web App via WebSocket.

## Architecture

- **Framework**: Strands Agents (AWS-native multi-agent orchestration)
- **Runtime**: AWS Lambda (deployed to AgentCore Runtime)
- **Language**: Python 3.11+
- **Dependencies**: See `requirements.txt`

## Project Structure

```
python/
├── src/
│   └── supervisor_agent/
│       ├── __init__.py          # Package initialization
│       ├── agent.py             # Main agent logic (task 7.2)
│       ├── config.py            # Configuration models
│       ├── models.py            # Data models
│       └── handler.py           # Lambda handler
├── config/
│   ├── agent-config.json        # Agent configuration
│   └── sub-agents.json          # Sub-agent registry
├── tests/                       # Unit tests (optional)
├── requirements.txt             # Python dependencies
├── setup.py                     # Package setup
├── pyproject.toml              # Build configuration
└── README.md                    # This file
```

## Installation

### Local Development

```bash
# Create virtual environment
python3.11 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Install in development mode
pip install -e .
```

### Testing

```bash
# Install dev dependencies
pip install -e ".[dev]"

# Run tests
pytest

# Run tests with coverage
pytest --cov=supervisor_agent
```

## Configuration

The agent is configured via environment variables and JSON configuration files.

### Environment Variables

- `AGENT_NAME`: Name of the agent (default: "supervisor-agent")
- `AGENT_VERSION`: Version of the agent (default: "1.0.0")
- `AGENTCORE_MEMORY_ENDPOINT`: AgentCore Memory service endpoint
- `AGENTCORE_GATEWAY_ENDPOINT`: AgentCore Gateway service endpoint
- `AGENTCORE_IDENTITY_ENDPOINT`: AgentCore Identity service endpoint
- `AGENTCORE_RUNTIME_ENDPOINT`: AgentCore Runtime service endpoint
- `AWS_REGION`: AWS region (default: "us-east-1")
- `WEBSOCKET_API_ENDPOINT`: WebSocket API endpoint for insights
- `LOG_LEVEL`: Logging level (default: "INFO")
- `INTENT_ANALYSIS_MODEL`: Bedrock model for intent analysis
- `MAX_SUB_AGENT_RETRIES`: Maximum retries for sub-agent calls (default: 3)
- `SUB_AGENT_TIMEOUT_SECONDS`: Timeout for sub-agent calls (default: 30)

### Configuration Files

#### agent-config.json

Main agent configuration with AgentCore service endpoints and behavior settings.

#### sub-agents.json

Registry of available sub-agents with their capabilities and MCP server connections.

## Usage

### Lambda Handler

The agent is deployed as a Lambda function and invoked via the AgentCore Runtime.

```python
from supervisor_agent import SupervisorAgent, SupervisorAgentConfig

# Configuration is loaded from environment variables
# See handler.py for Lambda integration
```

### Event Types

The agent handles three types of events:

1. **Transcription Event**: Process real-time transcription
   ```json
   {
     "type": "transcription",
     "transcription": {
       "session_id": "session-123",
       "timestamp": 1234567890.0,
       "speaker": "CLIENT",
       "text": "I have a problem with my laptop",
       "is_partial": false,
       "confidence": 0.95
     },
     "context": { ... }
   }
   ```

2. **Session Start**: Initialize new call session
   ```json
   {
     "type": "session_start",
     "session_id": "session-123",
     "client_phone": "+1234567890",
     "operator_id": "operator-456"
   }
   ```

3. **Session End**: Finalize call session
   ```json
   {
     "type": "session_end",
     "context": { ... }
   }
   ```

## Deployment

The agent is deployed using AWS CDK. See `packages/infrastructure/src/constructs/supervisor-agent.ts`.

```bash
# From the infrastructure package
cd packages/infrastructure
npm run build
cdk deploy
```

## Development Roadmap

- [x] Task 7.1: Project structure and configuration
- [ ] Task 7.2: Core agent logic (intent analysis, sub-agent delegation)
- [ ] Task 7.3: Sub-agent registry and dynamic routing
- [ ] Task 7.4: Error handling and graceful degradation
- [ ] Task 7.5: AgentCore Runtime deployment

## AgentCore Services Integration

### Memory

The agent uses AgentCore Memory for:
- **Short-term memory**: Current call context (transcription, intent, topics)
- **Long-term memory**: Client history, preferences, resolution patterns

### Gateway

The agent uses AgentCore Gateway to:
- Invoke sub-agents (Service Desk Agent, Knowledgebase Agent)
- Access MCP servers (HaloPSA, Confluence)

### Identity

The agent uses AgentCore Identity to:
- Retrieve credentials for MCP server authentication
- Manage secure token storage

### Runtime

The agent is hosted on AgentCore Runtime:
- Serverless execution with session isolation
- Automatic scaling and high availability
- Integration with other AgentCore services

## Sub-Agents

The Supervisor Agent orchestrates two specialized sub-agents:

1. **Service Desk Agent**: Queries HaloPSA for ticket information
2. **Knowledgebase Agent**: Searches Confluence for knowledge articles

New sub-agents can be added by:
1. Registering in `config/sub-agents.json`
2. Implementing the agent logic
3. Deploying to AgentCore Runtime

## Monitoring

The agent integrates with AgentCore Observability for:
- Execution tracing with AWS X-Ray
- CloudWatch metrics and logs
- Agent performance monitoring
- Cost tracking (token usage, API calls)

## License

Copyright (c) 2024. All rights reserved.
