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
# Create virtual environment (Python 3.11+ required, 3.13 works fine)
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Install in development mode
pip install -e .
```

**Note**: If you don't have Python 3.11+, install it first:
- **macOS**: `brew install python@3.11` or use the version you have (3.13 works)
- **Ubuntu/Debian**: `sudo apt install python3.11`
- **Windows**: Download from [python.org](https://www.python.org/downloads/)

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


## Troubleshooting

### Installation Issues

#### "Could not find a version that satisfies the requirement aws-agentcore-runtime"

The `aws-agentcore-runtime` and `strands-agents` packages are AWS-specific and only available in the Lambda runtime environment. For local development:

1. **Remove these dependencies** from requirements.txt (already done in the updated version)
2. **Use mocked tests** which don't require these packages
3. **Deploy to AWS** to test with real AgentCore services

The updated `requirements.txt` has removed these dependencies for local development.

#### "No module named 'asyncio'"

The `asyncio` module is built into Python 3.4+, so you don't need to install it separately. Remove it from requirements.txt if present.

### Running Locally

For local development without AWS services:

```bash
# Install dependencies
pip install -r requirements.txt

# Run tests (uses mocked AWS clients)
pytest tests/ -v

# Run specific test
pytest tests/test_agent.py::test_start_session -v
```

### AWS Credentials

For testing with real AWS services, configure credentials:

```bash
# Option 1: AWS CLI
aws configure

# Option 2: Environment variables
export AWS_ACCESS_KEY_ID="your-key"
export AWS_SECRET_ACCESS_KEY="your-secret"
export AWS_REGION="us-east-1"

# Option 3: AWS SSO
aws sso login --profile your-profile
export AWS_PROFILE=your-profile
```

### Import Errors

If you get import errors when running the agent:

```bash
# Make sure you're in the virtual environment
source venv/bin/activate

# Reinstall in development mode
pip install -e .

# Or add to PYTHONPATH
export PYTHONPATH="${PYTHONPATH}:$(pwd)/src"
```

### Testing Without Deployment

The agent is designed for AWS Lambda deployment, but you can test the logic locally:

```python
# Example: Test intent analysis locally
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
intent = analyzer.analyze_keywords("I have a problem with my laptop")
print(intent)
```

### Common Errors

**Error**: `ModuleNotFoundError: No module named 'supervisor_agent'`
**Solution**: Install the package in development mode: `pip install -e .`

**Error**: `botocore.exceptions.NoCredentialsError`
**Solution**: Configure AWS credentials (see above) or use mocked tests

**Error**: `ClientError: An error occurred (AccessDeniedException)`
**Solution**: Ensure your AWS IAM role/user has permissions for Bedrock, AgentCore services

### Development Tips

1. **Use pytest fixtures** for common test setup (see `tests/test_agent.py`)
2. **Mock AWS services** using `pytest-mock` or `moto` for unit tests
3. **Test locally first** before deploying to AWS
4. **Use environment variables** for configuration instead of hardcoding
5. **Check CloudWatch Logs** when debugging deployed Lambda functions
