# Service Desk Agent

Specialized AWS AgentCore agent for querying HaloPSA ticketing system.

## Overview

The Service Desk Agent is a specialized sub-agent that interfaces with the HaloPSA MCP Server to retrieve and manage support tickets. It is invoked by the Supervisor Agent when ticket information is needed during a call.

## Features

- **Query by Phone**: Find all tickets associated with a client's phone number
- **Query by Name**: Find all tickets associated with a client's name
- **Get Ticket Details**: Retrieve detailed information about a specific ticket
- **Search Tickets**: Search for tickets using keywords

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Supervisor Agent                          │
│  (Orchestrates call handling and delegates to sub-agents)   │
└────────────────────────────┬────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────┐
│                  Service Desk Agent                          │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  AgentCore Runtime (Lambda)                           │  │
│  │  - Processes ticket queries                           │  │
│  │  - Formats responses                                  │  │
│  │  - Handles errors and retries                         │  │
│  └───────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  HaloPSA MCP Client                                   │  │
│  │  - Authenticates via AgentCore Identity               │  │
│  │  - Invokes MCP tools via AgentCore Gateway            │  │
│  │  - Implements rate limiting                           │  │
│  └───────────────────────────────────────────────────────┘  │
└────────────────────────────┬────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────┐
│              AgentCore Gateway                               │
│  (Routes requests to HaloPSA MCP Server)                    │
└────────────────────────────┬────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────┐
│              HaloPSA MCP Server                              │
│  (Provides access to HaloPSA ticketing system)              │
└─────────────────────────────────────────────────────────────┘
```

## Project Structure

```
service-desk-agent/
├── python/                          # Python implementation
│   ├── src/
│   │   └── service_desk_agent/
│   │       ├── __init__.py         # Package initialization
│   │       ├── agent.py            # Main agent logic
│   │       ├── config.py           # Configuration models
│   │       ├── models.py           # Data models
│   │       ├── mcp_client.py       # HaloPSA MCP client
│   │       └── handler.py          # Lambda handler
│   ├── tests/                      # Unit tests
│   ├── config/                     # Configuration files
│   ├── requirements.txt            # Python dependencies
│   ├── pyproject.toml             # Project metadata
│   ├── setup.py                   # Setup script
│   ├── Makefile                   # Build commands
│   └── README.md                  # Python package README
├── DEPLOYMENT.md                  # Deployment guide
└── README.md                      # This file
```

## Quick Start

### Prerequisites

- Python 3.11+
- AWS Account with AgentCore configured
- HaloPSA MCP Server deployed

### Installation

```bash
cd python
pip install -e ".[dev]"
```

### Testing

```bash
# Run tests
make test

# Or directly with pytest
pytest tests/ -v
```

### Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for detailed deployment instructions.

```bash
# Deploy via CDK
cd ../../../infrastructure
npm run cdk deploy ServiceDeskStack
```

## Usage

### Request Format

```json
{
  "action": "query_by_phone",
  "parameters": {
    "phone_number": "+1234567890"
  },
  "context": {
    "session_id": "abc123",
    "client_name": "John Doe"
  },
  "timeout_seconds": 30
}
```

### Response Format

```json
{
  "request_id": "uuid",
  "timestamp": "2024-01-01T12:00:00Z",
  "success": true,
  "tickets": [
    {
      "ticket_id": "TICKET-123",
      "client_name": "John Doe",
      "phone_number": "+1234567890",
      "issue_description": "Laptop not turning on",
      "status": "open",
      "priority": "high",
      "assigned_to": "Tech Support",
      "pending_orders": [
        {
          "order_id": "ORDER-456",
          "description": "Replacement laptop battery",
          "status": "shipped",
          "estimated_delivery": "2024-01-05"
        }
      ],
      "created_at": "2024-01-01T10:00:00Z",
      "updated_at": "2024-01-01T11:30:00Z"
    }
  ],
  "metadata": {
    "execution_time_seconds": 1.23,
    "action": "query_by_phone",
    "agent_name": "service-desk-agent",
    "agent_version": "1.0.0"
  }
}
```

## API Reference

### Actions

#### query_by_phone

Query tickets by client phone number.

**Parameters:**
- `phone_number` (string): Client phone number

**Returns:** List of open tickets associated with the phone number

#### query_by_name

Query tickets by client name.

**Parameters:**
- `client_name` (string): Client name

**Returns:** List of open tickets associated with the client

#### get_ticket_details

Get detailed information about a specific ticket.

**Parameters:**
- `ticket_id` (string): Ticket identifier

**Returns:** Ticket information including pending orders

#### search_tickets

Search tickets by keywords.

**Parameters:**
- `keywords` (array of strings): Keywords to search for

**Returns:** List of matching tickets sorted by priority

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `AGENT_NAME` | Agent name | `service-desk-agent` |
| `AGENT_VERSION` | Agent version | `1.0.0` |
| `AGENTCORE_GATEWAY_ENDPOINT` | AgentCore Gateway endpoint | Required |
| `AGENTCORE_IDENTITY_ENDPOINT` | AgentCore Identity endpoint | Required |
| `AGENTCORE_RUNTIME_ENDPOINT` | AgentCore Runtime endpoint | Required |
| `AWS_REGION` | AWS region | `us-east-1` |
| `HALOPSA_MCP_SERVER_NAME` | HaloPSA MCP server name | `halopsa-mcp-server` |
| `HALOPSA_TIMEOUT_SECONDS` | HaloPSA API timeout | `30` |
| `HALOPSA_MAX_RETRIES` | Max retry attempts | `3` |
| `HALOPSA_RATE_LIMIT` | Requests per second | `10` |
| `LOG_LEVEL` | Logging level | `INFO` |
| `RESPONSE_TIMEOUT_SECONDS` | Response timeout | `30` |

## Error Handling

The agent implements comprehensive error handling:

- **Authentication Errors**: Automatically retries with fresh credentials
- **Rate Limiting**: Implements exponential backoff
- **Timeouts**: Returns partial results or error response
- **MCP Server Unavailable**: Returns graceful error message

## Monitoring

### CloudWatch Metrics

- `ServiceDeskAgent.Invocations`: Number of invocations
- `ServiceDeskAgent.Duration`: Execution time
- `ServiceDeskAgent.Errors`: Failed invocations
- `ServiceDeskAgent.TicketsFound`: Number of tickets returned
- `ServiceDeskAgent.MCPServerLatency`: HaloPSA API latency

### CloudWatch Logs

Logs are available at: `/aws/lambda/ServiceDeskAgent`

### Alarms

- High error rate (>5%)
- High latency (>5 seconds)
- MCP server unavailable

## Development

### Adding New Capabilities

1. Add method to `ServiceDeskAgent` class in `agent.py`
2. Add corresponding MCP client method in `mcp_client.py`
3. Update action routing in `process_request` method
4. Add tests in `tests/` directory
5. Update documentation

### Testing Locally

```bash
# Set up environment
export AGENTCORE_GATEWAY_ENDPOINT="https://gateway.agentcore.us-east-1.amazonaws.com"
export AGENTCORE_IDENTITY_ENDPOINT="https://identity.agentcore.us-east-1.amazonaws.com"
export AGENTCORE_RUNTIME_ENDPOINT="https://runtime.agentcore.us-east-1.amazonaws.com"

# Run tests
pytest tests/ -v

# Test specific functionality
pytest tests/test_agent.py::test_query_by_phone -v
```

## Troubleshooting

See [DEPLOYMENT.md](./DEPLOYMENT.md#troubleshooting) for common issues and solutions.

## Contributing

1. Make changes in the `python/` directory
2. Add tests for new functionality
3. Run tests: `make test`
4. Update documentation
5. Deploy and verify: `npm run cdk deploy ServiceDeskStack`

## License

Copyright © 2024 AgentCore Service Desk System
