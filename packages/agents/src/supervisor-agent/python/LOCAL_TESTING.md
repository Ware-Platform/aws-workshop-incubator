# Running Supervisor Agent Locally

The Supervisor Agent is designed to run as an AWS Lambda function, but you can test it locally in several ways.

## ✅ Quick Start (You're Already Set Up!)

Your environment is ready:
- ✓ Python 3.13 virtual environment created
- ✓ All dependencies installed
- ✓ Package installed in development mode
- ✓ All 19 tests passing

## Testing Options

### 1. Run Unit Tests (Recommended)

The easiest way to verify everything works:

```bash
cd packages/agents/src/supervisor-agent/python
source venv/bin/activate
pytest tests/ -v
```

**Output**: 19 tests pass, covering all agent functionality with mocked AWS services.

### 2. Test Intent Analysis

Run the local test script to see intent analysis in action:

```bash
python test_local.py
```

**What it does**:
- Analyzes sample phrases to determine intent
- Shows which sub-agents would be triggered
- Extracts keywords and priorities
- **No AWS services required!**

**Example output**:
```
'I have a problem with my laptop'
  → Intent: requires_ticket_lookup=True requires_knowledge=False keywords=['laptop']

'Where is my order?'
  → Intent: requires_ticket_lookup=True requires_knowledge=True

'How do I reset my password?'
  → Intent: requires_ticket_lookup=False requires_knowledge=True keywords=['password']
```

### 3. Interactive Python Shell

Test components interactively:

```bash
python
```

```python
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
intent = analyzer.analyze_keywords("My computer won't start")
print(intent)
```

### 4. AWS SAM Local (Most Realistic)

Test the Lambda handler locally with AWS SAM:

```bash
# Install SAM CLI (one-time)
brew install aws-sam-cli  # macOS
# or follow: https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html

# Invoke with test event
sam local invoke SupervisorAgentFunction -e events/transcription.json
```

This runs the actual Lambda handler in a Docker container that mimics the AWS Lambda environment.

## What Can You Test Locally?

### ✅ Works Without AWS

- Intent analysis (keyword extraction, priority detection)
- Data model validation
- Configuration loading
- Unit tests with mocked services

### ⚠️ Requires AWS or Mocks

- AgentCore Memory operations
- Sub-agent invocation
- WebSocket publishing
- Bedrock model calls

For these, either:
1. Run unit tests (uses mocks)
2. Deploy to AWS
3. Use SAM local with AWS credentials

## Common Commands

```bash
# Activate environment
source venv/bin/activate

# Run all tests
pytest tests/ -v

# Run specific test
pytest tests/test_agent.py::test_start_session -v

# Test intent analysis
python test_local.py

# Interactive Python
python

# Deactivate environment
deactivate
```

## File Structure

```
python/
├── src/supervisor_agent/     # Source code
│   ├── agent.py             # Main agent logic
│   ├── intent_analyzer.py   # Intent analysis (testable locally!)
│   ├── models.py            # Data models
│   └── handler.py           # Lambda handler
├── tests/                   # Unit tests (all pass!)
├── test_local.py            # Local test script
├── events/                  # Sample Lambda events
│   └── transcription.json
└── template.yaml            # SAM template
```

## Next Steps

1. **Explore the code**: Check out `src/supervisor_agent/agent.py`
2. **Modify and test**: Make changes, run `pytest` to verify
3. **Deploy to AWS**: When ready, use CDK to deploy

## Troubleshooting

**"ModuleNotFoundError: No module named 'supervisor_agent'"**
```bash
pip install -e .
```

**"No AWS credentials"**
- For unit tests: No problem, they use mocks
- For SAM local: Configure AWS CLI with `aws configure`

**Tests failing**
```bash
# Reinstall dependencies
pip install -r requirements.txt
pip install -e .
```

## Resources

- **QUICKSTART.md**: Quick reference guide
- **README.md**: Full documentation
- **tests/**: Example usage patterns
- **AWS SAM**: https://docs.aws.amazon.com/serverless-application-model/

---

**You're all set to develop locally! 🚀**

Run `python test_local.py` to see it in action.
