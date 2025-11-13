# Service Desk Agent

Specialized AWS AgentCore agent for querying HaloPSA ticketing system.

## Overview

The Service Desk Agent is a specialized agent that interfaces with the HaloPSA MCP Server to retrieve and manage support tickets. It provides capabilities for:

- Querying tickets by phone number
- Querying tickets by client name
- Retrieving detailed ticket information
- Searching tickets by keywords

## Architecture

The agent uses:
- **AgentCore Runtime**: Serverless hosting with session isolation
- **AgentCore Gateway**: MCP server integration for HaloPSA
- **AgentCore Identity**: Secure credential management for HaloPSA API

## Installation

```bash
# Install dependencies
pip install -e ".[dev]"

# Or using make
make install
```

## Configuration

The agent requires the following configuration:

```json
{
  "agent_name": "service-desk-agent",
  "agentcore": {
    "gateway_endpoint": "https://gateway.agentcore.us-east-1.amazonaws.com",
    "identity_endpoint": "https://identity.agentcore.us-east-1.amazonaws.com",
    "runtime_endpoint": "https://runtime.agentcore.us-east-1.amazonaws.com",
    "region": "us-east-1"
  },
  "halopsa": {
    "mcp_server_name": "halopsa-mcp-server",
    "timeout_seconds": 30,
    "max_retries": 3
  }
}
```

## Usage

```python
from service_desk_agent import ServiceDeskAgent, ServiceDeskAgentConfig

# Initialize agent
config = ServiceDeskAgentConfig(...)
agent = ServiceDeskAgent(config)

# Query tickets by phone
tickets = await agent.query_by_phone("+1234567890")

# Query tickets by name
tickets = await agent.query_by_name("John Doe")

# Get ticket details
ticket = await agent.get_ticket_details("TICKET-123")

# Search tickets
results = await agent.search_tickets(["laptop", "broken"])
```

## Testing

```bash
# Run tests
pytest tests/ -v

# Or using make
make test
```

## Deployment

The agent is deployed to AWS AgentCore Runtime using AWS CDK. See the infrastructure package for deployment configuration.

```bash
# Deploy via CDK
cd ../../../infrastructure
npm run cdk deploy
```

## API Reference

### ServiceDeskAgent

Main agent class for HaloPSA ticket operations.

#### Methods

- `query_by_phone(phone_number: str) -> List[TicketInfo]`
- `query_by_name(client_name: str) -> List[TicketInfo]`
- `get_ticket_details(ticket_id: str) -> TicketInfo`
- `search_tickets(keywords: List[str]) -> List[TicketInfo]`

### Models

- `TicketInfo`: Ticket information model
- `OrderInfo`: Order information model
- `ServiceDeskAgentRequest`: Request model
- `ServiceDeskAgentResponse`: Response model
