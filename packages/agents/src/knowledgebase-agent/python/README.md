# Knowledgebase Agent

Specialized AWS AgentCore agent that interfaces with Confluence MCP Server to retrieve knowledge base articles for the Service Desk system.

## Overview

The Knowledgebase Agent provides intelligent knowledge base search capabilities:
- Search articles by keywords extracted from call transcriptions
- Retrieve detailed article content
- Rank results by relevance
- Return top 5 most relevant articles

## Architecture

- **Framework**: Strands Agents (AWS-native multi-agent orchestration)
- **Runtime**: AWS AgentCore Runtime (serverless)
- **Integration**: Confluence MCP Server via AgentCore Gateway
- **Authentication**: AgentCore Identity token vault

## Installation

```bash
# Install dependencies
pip install -e .

# Install with dev dependencies
pip install -e ".[dev]"
```

## Configuration

Configuration is loaded from `config/agent-config.json` with environment variable substitution:

```json
{
  "agent_name": "knowledgebase-agent",
  "agentcore": {
    "gateway_endpoint": "${AGENTCORE_GATEWAY_ENDPOINT}",
    "identity_endpoint": "${AGENTCORE_IDENTITY_ENDPOINT}",
    "runtime_endpoint": "${AGENTCORE_RUNTIME_ENDPOINT}",
    "region": "${AWS_REGION}"
  },
  "confluence": {
    "mcp_server_name": "confluence-mcp-server",
    "max_results": 5
  }
}
```

## Usage

```python
from knowledgebase_agent import KnowledgebaseAgent, KnowledgebaseAgentConfig

# Initialize agent
config = KnowledgebaseAgentConfig.from_file("config/agent-config.json")
agent = KnowledgebaseAgent(config)

# Search for articles
request = KnowledgebaseAgentRequest(
    action="search",
    parameters={
        "query": "laptop password reset",
        "limit": 5
    }
)

response = await agent.process_request(request)

# Access results
for article in response.articles:
    print(f"{article.title}: {article.url}")
```

## Capabilities

### Search Articles
Search Confluence knowledge base by keywords:
- Keyword extraction and processing
- Relevance ranking
- Category filtering
- Top N results (default: 5)

### Get Article
Retrieve detailed article content:
- Full article text
- Metadata (author, last updated)
- Related articles

## Integration with Supervisor Agent

The Knowledgebase Agent is invoked by the Supervisor Agent when:
- Issue keywords are detected in call transcription
- Operator requests knowledge base search
- Related articles are needed for context

## Deployment

Deployment is handled by AWS CDK:

```bash
# Deploy via CDK
cd packages/infrastructure
npm run cdk deploy
```

The agent is deployed to:
- AWS AgentCore Runtime (serverless)
- Registered with AgentCore Gateway
- Credentials stored in AgentCore Identity

## Testing

```bash
# Run tests
make test

# Or directly with pytest
pytest tests/ -v
```

## Error Handling

The agent implements graceful degradation:
- **MCP Server Unavailable**: Returns empty results with error message
- **Rate Limiting**: Exponential backoff with retries
- **Timeout**: Returns partial results if available
- **Authentication Failure**: Logs error and notifies Supervisor Agent

## Monitoring

Metrics available via AgentCore Observability:
- Search requests per minute
- Average response time
- Success/failure rate
- MCP server latency
- Token usage

## Requirements

Implements requirements:
- 4.1: Query Confluence MCP Server with keywords
- 4.2: Return up to 5 most relevant articles within 3 seconds
- 4.3: Include article title, summary, and link
- 4.4: Rank results by relevance
- 4.5: Handle authentication via AgentCore Identity
