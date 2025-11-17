# Error Handling and Graceful Degradation

## Overview

This document describes the error handling and graceful degradation features implemented in the Supervisor Agent (Task 7.4).

## Features Implemented

### 1. Retry Logic with Exponential Backoff

The sub-agent client now implements sophisticated retry logic:

- **Configurable retries**: Default 3 retries, configurable via `max_sub_agent_retries`
- **Exponential backoff**: Base delay of 1s, doubling each retry (1s, 2s, 4s, etc.)
- **Maximum backoff**: Capped at 30 seconds to prevent excessive delays
- **Jitter**: Random jitter added to prevent thundering herd problem
- **Timeout handling**: Each invocation has a configurable timeout (default 30s)

#### Retryable Error Types

**AWS Errors:**
- `ThrottlingException`
- `ServiceUnavailable`
- `TooManyRequestsException`
- `RequestTimeout`
- `InternalServerError`
- `ServiceException`

**Sub-Agent Errors:**
- `MCP_SERVER_UNAVAILABLE`
- `MCP_SERVER_TIMEOUT`
- `CONNECTION_ERROR`
- `RATE_LIMIT`
- `TEMPORARY_ERROR`

### 2. Error Handling Wrapper

The `invoke_agent` method now includes comprehensive error handling:

```python
async def invoke_agent(request, retry_count=0) -> SubAgentResponse:
    # Wraps Lambda invocation with timeout
    # Catches and handles all error types
    # Implements retry logic for transient failures
    # Returns structured error responses
```

Key features:
- Timeout enforcement using `asyncio.wait_for`
- Graceful handling of Lambda function errors
- Structured error responses with error codes and messages
- Retry metadata tracking

### 3. Fallback Responses

When sub-agents fail, the system provides user-friendly fallback messages:

#### Error-Specific Messages

- **TIMEOUT**: "The {service} is taking longer than expected to respond. Please try again in a moment."
- **MCP_SERVER_UNAVAILABLE**: "The {service} is temporarily unavailable. You can continue assisting the client manually."
- **RATE_LIMIT**: "The {service} is experiencing high traffic. Please try again in a few seconds."
- **AUTHENTICATION_ERROR**: "Unable to authenticate with the {service}. Please contact your administrator."

#### General Fallback

When all sub-agents fail, the system sends a comprehensive fallback insight:

```json
{
  "type": "general",
  "data": {
    "message": "All automated assistance services are currently unavailable...",
    "intent_summary": "Client issue summary",
    "keywords": ["laptop", "problem"],
    "priority": "medium",
    "suggestions": [
      "Manually search for tickets in HaloPSA...",
      "Search Confluence manually for: laptop, problem"
    ]
  }
}
```

### 4. Error Notification Messages

Error insights sent to the Web App include:

- **Error code**: Technical error identifier
- **User message**: Friendly explanation
- **Retry count**: Number of retry attempts made
- **Is temporary**: Whether the error might resolve on retry
- **Agent name**: Which service failed
- **Suggestions**: Manual actions the operator can take

Example error insight:

```json
{
  "type": "error",
  "timestamp": "2025-11-14T16:20:16.899855",
  "data": {
    "agent": "service-desk-agent",
    "error_code": "TIMEOUT",
    "error": "Request timed out",
    "message": "The ticket system is taking longer than expected to respond...",
    "retry_count": 3,
    "is_temporary": true
  },
  "session_id": "test-session"
}
```

### 5. Graceful Degradation

The system continues operating even when sub-agents fail:

- **Partial success**: If one sub-agent succeeds and another fails, successful results are still displayed
- **Capability unavailable**: If a capability isn't registered, a helpful message is sent
- **Parallel execution**: Sub-agents are invoked in parallel, failures don't block other agents
- **Exception handling**: Unhandled exceptions are caught and converted to error responses

#### Delegation Flow

```
1. Analyze intent → Determine required capabilities
2. Check agent registry → Find agents for capabilities
3. Create requests → Prepare sub-agent invocations
4. Invoke in parallel → Execute all requests simultaneously
5. Process responses:
   - Success → Send insight to Web App
   - Failure → Send error insight with fallback message
6. If all failed → Send general fallback guidance
```

## Configuration

### Error Handling Config

New configuration section in `config.py`:

```python
class ErrorHandlingConfig(BaseModel):
    max_retries: int = 3
    base_backoff_seconds: float = 1.0
    max_backoff_seconds: float = 30.0
    enable_jitter: bool = True
    timeout_seconds: int = 30
    enable_graceful_degradation: bool = True
```

### Usage

```python
config = SupervisorAgentConfig(
    error_handling=ErrorHandlingConfig(
        max_retries=5,
        timeout_seconds=45
    )
)
```

## Testing

All error handling features are covered by tests:

- `test_delegate_handles_sub_agent_failure`: Verifies error insights and fallback messages
- Existing tests updated to handle new error response format
- All 19 tests passing

## Benefits

1. **Resilience**: System continues operating despite transient failures
2. **User Experience**: Operators receive helpful messages instead of technical errors
3. **Observability**: Detailed error tracking with retry counts and error codes
4. **Flexibility**: Easy to add new error types and fallback messages
5. **Performance**: Exponential backoff prevents overwhelming failing services

## Future Enhancements

Potential improvements for future iterations:

1. Circuit breaker pattern for repeatedly failing services
2. Metrics collection for error rates and retry success
3. Dynamic timeout adjustment based on historical performance
4. Fallback to cached data when services are unavailable
5. Priority-based retry strategies (critical vs. non-critical operations)
