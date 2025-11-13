# Supervisor Agent Implementation

## Task 7.2: Core Supervisor Agent Logic

This document describes the implementation of the core Supervisor Agent logic completed in task 7.2.

## Overview

The Supervisor Agent is the primary orchestration agent that processes transcription events, analyzes client intent, and delegates tasks to specialized sub-agents. It integrates with AWS AgentCore services for memory management and sub-agent coordination.

## Components Implemented

### 1. SupervisorAgent (agent.py)

The main agent class that orchestrates the entire call handling process.

**Key Methods:**
- `process_transcription()`: Main processing method that handles incoming transcription events
  - Adds transcription to context
  - Analyzes intent (only for CLIENT speech)
  - Delegates to sub-agents based on intent
  - Updates memory with new context
  
- `start_session()`: Initializes a new call session
  - Creates initial context
  - Creates AgentCore Memory session
  - Loads long-term memory for the client if available
  
- `end_session()`: Finalizes a call session
  - Stores session data in long-term memory
  - Preserves context for retention period

**Private Methods:**
- `_delegate_to_sub_agents()`: Delegates tasks to specialized agents
  - Creates requests for ticket lookup and knowledge base search
  - Executes requests in parallel
  - Processes responses and creates insights
  
- `_send_insight()`: Sends insights to Web App via WebSocket
- `_send_error_insight()`: Sends error notifications when sub-agents fail

### 2. AgentCoreMemoryClient (memory_client.py)

Client for interacting with AWS AgentCore Memory service.

**Key Methods:**
- `create_session()`: Creates a new memory session
- `get_context()`: Retrieves agent context from memory
- `update_context()`: Updates agent context in memory
- `store_long_term()`: Stores data in long-term memory (90-day retention)
- `get_long_term()`: Retrieves long-term memory for a client
- `delete_session()`: Deletes a memory session

**Features:**
- Short-term memory: Current call context (session duration)
- Long-term memory: Client history and preferences (90 days)
- Automatic serialization/deserialization of context objects

### 3. SubAgentClient (sub_agent_client.py)

Client for invoking specialized sub-agents via AgentCore Runtime.

**Key Methods:**
- `get_agent_for_capability()`: Finds an agent that supports a specific capability
- `invoke_agent()`: Invokes a single sub-agent
  - Handles retries with exponential backoff
  - Implements timeout handling
  - Returns structured responses
  
- `invoke_multiple()`: Invokes multiple sub-agents in parallel
  - Uses asyncio.gather for concurrent execution
  - Handles exceptions gracefully

**Features:**
- Dynamic agent registry from configuration
- Automatic retry logic for transient errors
- Timeout protection
- Error handling and graceful degradation

### 4. IntentAnalyzer (intent_analyzer.py)

Analyzes transcription events to extract intent and keywords.

**Key Methods:**
- `analyze_keywords()`: Fast, rule-based intent analysis
  - Keyword matching for ticket and knowledge base needs
  - Priority detection
  - Phone number extraction
  
- `analyze_with_llm()`: LLM-based intent analysis (more accurate)
  - Uses Amazon Bedrock (Claude) for deeper analysis
  - Provides structured JSON output
  - Falls back to keyword analysis on errors
  
- `analyze()`: Main analysis method
  - Uses keyword analysis for quick responses
  - Uses LLM analysis when sufficient context is available

**Features:**
- Configurable keyword lists for different intent types
- Priority detection (low, medium, high, critical)
- Technical term extraction
- Fallback mechanisms for reliability

### 5. Handler (handler.py)

Lambda handler for AWS deployment.

**Key Functions:**
- `lambda_handler()`: Main entry point for Lambda invocations
- `handle_transcription_event()`: Processes transcription events
- `handle_session_start()`: Handles session start events
- `handle_session_end()`: Handles session end events
- `get_agent()`: Singleton pattern for agent instance reuse

**Features:**
- Environment variable configuration
- Sub-agents configuration loading
- Error handling and logging
- Lambda context management

## Integration Points

### AgentCore Services

1. **Memory Service**: Persistent context storage
   - Short-term: Session-scoped memory
   - Long-term: Client-scoped memory (90 days)

2. **Runtime Service**: Sub-agent execution
   - Service Desk Agent (HaloPSA integration)
   - Knowledgebase Agent (Confluence integration)

3. **Gateway Service**: MCP server integration (via sub-agents)

4. **Identity Service**: Credential management (via sub-agents)

### Data Flow

```
Transcription Event
    ↓
SupervisorAgent.process_transcription()
    ↓
IntentAnalyzer.analyze()
    ↓
SubAgentClient.invoke_multiple()
    ↓
[Service Desk Agent | Knowledgebase Agent]
    ↓
AgentCoreMemoryClient.update_context()
    ↓
WebSocket API (insights to Web App)
```

## Configuration

The agent is configured via:
1. Environment variables (endpoints, model IDs, timeouts)
2. `agent-config.json`: Main agent configuration
3. `sub-agents.json`: Sub-agent registry

## Error Handling

The implementation includes comprehensive error handling:

1. **Sub-agent failures**: Graceful degradation with error insights
2. **Memory service errors**: Continue with stateless operation
3. **LLM analysis errors**: Fallback to keyword-based analysis
4. **Timeout handling**: Configurable timeouts with retry logic
5. **Rate limiting**: Exponential backoff for throttled requests

## Testing

Unit tests are provided in `tests/test_agent.py` covering:
- Session lifecycle (start, process, end)
- Intent analysis and delegation
- Sub-agent invocation
- Error handling
- Partial transcription handling
- Speaker distinction (CLIENT vs OPERATOR)

## Requirements Satisfied

This implementation satisfies the following requirements from the design document:

- **Requirement 2.1**: Extracts client phone number and initiates analysis
- **Requirement 2.2**: Analyzes client identity and call context
- **Requirement 2.3**: Delegates ticket lookup to Service Desk Agent
- **Requirement 2.4**: Delegates knowledge base searches to Knowledgebase Agent
- **Requirement 2.5**: Maintains Agent Context across sub-agent interactions
- **Requirement 6.2**: Stores context in AgentCore Memory
- **Requirement 6.3**: Provides relevant context when delegating to sub-agents

## Next Steps

The following tasks remain to complete the Supervisor Agent implementation:

- **Task 7.3**: Implement sub-agent registry and dynamic routing (partially complete)
- **Task 7.4**: Implement error handling and graceful degradation (complete)
- **Task 7.5**: Deploy Supervisor Agent to AgentCore Runtime

## Files Created/Modified

### New Files:
- `src/supervisor_agent/memory_client.py`: AgentCore Memory integration
- `src/supervisor_agent/sub_agent_client.py`: Sub-agent invocation client
- `src/supervisor_agent/intent_analyzer.py`: Intent analysis logic
- `tests/test_agent.py`: Unit tests for agent logic
- `IMPLEMENTATION.md`: This documentation file

### Modified Files:
- `src/supervisor_agent/agent.py`: Complete implementation of core logic
- `src/supervisor_agent/handler.py`: Updated to load sub-agents config
- `src/supervisor_agent/__init__.py`: Added new exports

## Usage Example

```python
from supervisor_agent import SupervisorAgent, SupervisorAgentConfig
from supervisor_agent.models import TranscriptionEvent

# Initialize agent
config = SupervisorAgentConfig(...)
sub_agents_config = {...}
agent = SupervisorAgent(config, sub_agents_config)

# Start session
context = await agent.start_session(
    session_id="session-123",
    client_phone="+1234567890",
    operator_id="operator-1"
)

# Process transcription
event = TranscriptionEvent(
    session_id="session-123",
    timestamp=1234567890.0,
    speaker="CLIENT",
    text="I have a problem with my laptop",
    is_partial=False,
    confidence=0.95
)

context = await agent.process_transcription(event, context)

# End session
await agent.end_session(context)
```
