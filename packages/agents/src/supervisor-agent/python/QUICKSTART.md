# Supervisor Agent - Quick Start Guide

## ✅ You're All Set!

Your supervisor agent is now installed and ready for local development.

## What Just Happened

1. ✓ Created Python virtual environment with Python 3.13
2. ✓ Installed all dependencies (boto3, pydantic, aiohttp, etc.)
3. ✓ Installed supervisor-agent package in development mode
4. ✓ Ran 19 tests - all passing!

## Quick Commands

### Activate Virtual Environment

```bash
cd packages/agents/src/supervisor-agent/python
source venv/bin/activate
```

### Run Tests

```bash
# Run all tests
pytest tests/ -v

# Run specific test file
pytest tests/test_agent.py -v

# Run with coverage
pytest --cov=supervisor_agent tests/
```

### Check Installation

```bash
python -c "import supervisor_agent; print('✓ Working!')"
```

### Deactivate Virtual Environment

```bash
deactivate
```

## Project Structure

```
python/
├── src/supervisor_agent/     # Main package
│   ├── agent.py             # Core agent logic
│   ├── config.py            # Configuration
│   ├── models.py            # Data models
│   ├── handler.py           # Lambda handler
│   ├── intent_analyzer.py   # Intent analysis
│   ├── memory_client.py     # Memory operations
│   └── sub_agent_client.py  # Sub-agent calls
├── tests/                   # Unit tests
├── venv/                    # Virtual environment (created)
└── requirements.txt         # Dependencies
```

## Running Locally

The supervisor agent is designed for AWS Lambda, but you can test it locally:

### Option 1: Run Tests (Easiest)

```bash
pytest tests/ -v
```

### Option 2: Interactive Python

```bash
python
>>> from supervisor_agent.intent_analyzer import IntentAnalyzer
>>> from supervisor_agent.config import SupervisorAgentConfig, AgentCoreConfig
>>> config = SupervisorAgentConfig(
...     agentcore=AgentCoreConfig(
...         memory_endpoint="https://test.com",
...         gateway_endpoint="https://test.com",
...         identity_endpoint="https://test.com",
...         runtime_endpoint="https://test.com",
...         region="us-east-1"
...     )
... )
>>> analyzer = IntentAnalyzer(config)
>>> intent = analyzer.analyze_keywords("I have a problem with my laptop")
>>> print(intent)
```

### Option 3: Local Test Script

```bash
python test_local.py
```

This simulates Lambda events locally with mocked AWS services.

### Option 4: AWS SAM Local (Most Realistic)

```bash
# Install SAM CLI
brew install aws-sam-cli  # macOS

# Invoke with test event
sam local invoke SupervisorAgentFunction -e events/transcription.json
```

## Next Steps

### 1. Explore the Code

```bash
# View the main agent logic
cat src/supervisor_agent/agent.py

# View the data models
cat src/supervisor_agent/models.py
```

### 2. Run Interactive Python

```bash
python
>>> from supervisor_agent.models import TranscriptionEvent
>>> event = TranscriptionEvent(
...     session_id="test-123",
...     timestamp=1234567890.0,
...     speaker="CLIENT",
...     text="I need help with my laptop",
...     is_partial=False,
...     confidence=0.95
... )
>>> print(event)
```

### 3. Modify and Test

1. Make changes to the code in `src/supervisor_agent/`
2. Run tests to verify: `pytest tests/ -v`
3. Changes are immediately available (editable install)

### 4. Deploy to AWS

When ready to deploy:

```bash
cd ../../../../infrastructure
npm run build
cdk deploy
```

## Common Tasks

### Add a New Dependency

```bash
# Add to requirements.txt
echo "new-package>=1.0.0" >> requirements.txt

# Install it
pip install -r requirements.txt
```

### Create a New Test

```bash
# Create test file
touch tests/test_my_feature.py

# Write test
cat > tests/test_my_feature.py << 'EOF'
import pytest
from supervisor_agent.agent import SupervisorAgent

def test_my_feature():
    # Your test here
    assert True
EOF

# Run it
pytest tests/test_my_feature.py -v
```

### Debug with Print Statements

```python
# In src/supervisor_agent/agent.py
def process_transcription(self, event):
    print(f"DEBUG: Processing {event.text}")  # Add this
    # ... rest of code
```

Then run tests to see output:
```bash
pytest tests/test_agent.py::test_process_transcription_client_speech -v -s
```

## Troubleshooting

### "command not found: python3"

Install Python:
- **macOS**: `brew install python@3.11`
- **Ubuntu**: `sudo apt install python3.11`
- **Windows**: Download from python.org

### "No module named 'supervisor_agent'"

Reinstall in development mode:
```bash
pip install -e .
```

### Tests Failing

1. Make sure you're in the virtual environment: `source venv/bin/activate`
2. Reinstall dependencies: `pip install -r requirements.txt`
3. Check for syntax errors in your changes

### Import Errors

```bash
# Verify installation
pip list | grep supervisor-agent

# Should show: supervisor-agent 1.0.0 /path/to/src
```

## Resources

- **Full README**: See `README.md` for detailed documentation
- **Implementation Guide**: See `IMPLEMENTATION.md` for architecture details
- **Deployment Guide**: See `DEPLOYMENT.md` for AWS deployment
- **Tests**: Check `tests/` directory for examples

## Need Help?

1. Check the README.md for detailed documentation
2. Look at existing tests in `tests/` for examples
3. Review the implementation in `src/supervisor_agent/`

---

**Happy coding! 🚀**
