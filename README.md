# AgentCore Service Desk System

AWS-based service desk system leveraging Amazon Bedrock AgentCore for intelligent, context-aware call handling.

## Project Structure

This is a monorepo containing the following packages:

```
packages/
├── shared-types/      # Shared TypeScript interfaces and types
├── infrastructure/    # AWS CDK infrastructure code
├── lambdas/          # Lambda function implementations
├── agents/           # AgentCore agent implementations (Strands framework)
└── web-app/          # Next.js web application
```

## Prerequisites

- Node.js 20.x or later
- AWS CLI configured with appropriate credentials
- AWS CDK CLI (`npm install -g aws-cdk`)

## Getting Started

### Install Dependencies

```bash
npm install
```

### Build All Packages

```bash
npm run build
```

### Deploy Infrastructure

Deploy to development environment:
```bash
npm run deploy:dev
```

Deploy to staging environment:
```bash
npm run deploy:staging
```

Deploy to production environment:
```bash
npm run deploy:prod
```

## Package Details

### shared-types

Contains all TypeScript interfaces and types used across the system:
- Call session models
- Transcription event types
- Agent interfaces
- WebSocket message types

### infrastructure

AWS CDK infrastructure definitions:
- Amazon Connect instance
- Amazon Transcribe configuration
- Lambda functions
- API Gateway WebSocket API
- AgentCore configurations
- DynamoDB tables

### lambdas

Lambda function implementations:
- Session Manager: Handles call session lifecycle
- Event Router: Routes transcription events to agents
- Insights Publisher: Publishes agent insights to WebSocket

### agents

AgentCore agent implementations using Strands framework:
- Supervisor Agent: Primary orchestration agent
- Service Desk Agent: HaloPSA integration
- Knowledgebase Agent: Confluence integration

### web-app

Next.js web application for Operators:
- Real-time call transcription display
- Agent-generated insights panel
- Call session management

## Development

Each package can be developed independently. See individual package READMEs for specific instructions.

## Architecture

The system integrates:
- Amazon Connect for telephony
- Amazon Transcribe for real-time speech-to-text
- Amazon Bedrock AgentCore for multi-agent orchestration
- API Gateway WebSocket for real-time UI updates
- HaloPSA MCP Server for ticket management
- Confluence MCP Server for knowledge base access

## License

Proprietary
