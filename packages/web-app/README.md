# AgentCore Service Desk - Web App

Real-time call handling interface with intelligent agent orchestration.

## Features

- **Real-time Transcription**: Live speech-to-text with speaker identification
- **AI Insights**: Agent-generated information from HaloPSA and Confluence
- **Call Management**: Session tracking and call lifecycle management
- **Export Functionality**: Export call summaries to PDF or text format

## Development

### Prerequisites

- Node.js 20+
- npm or yarn

### Setup

1. Install dependencies:
```bash
npm install
```

2. Create environment file:
```bash
cp .env.local.example .env.local
```

3. Configure environment variables in `.env.local`:
```env
NEXT_PUBLIC_WEBSOCKET_URL=wss://your-api-id.execute-api.us-east-1.amazonaws.com/prod
NEXT_PUBLIC_OPERATOR_ID=operator-001
```

4. Run development server:
```bash
npm run dev
```

5. Open [http://localhost:3000](http://localhost:3000)

## Build

### Production Build

```bash
npm run build
npm start
```

### Docker Build

```bash
docker build -t agentcore-web-app \
  --build-arg NEXT_PUBLIC_WEBSOCKET_URL=wss://your-api-url \
  .

docker run -p 3000:3000 agentcore-web-app
```

## Deployment

### Option 1: Static Export to S3 + CloudFront

The web app can be deployed as a static site using the CDK construct:

```typescript
import { WebAppConstruct } from './constructs/web-app';

const webApp = new WebAppConstruct(this, 'WebApp', {
  websocketUrl: webSocketApi.apiUrl,
  buildPath: '../web-app/out',
  domainName: 'app.example.com', // Optional
  certificateArn: 'arn:aws:acm:...', // Optional
});
```

Build for static export:
```bash
npm run build
```

### Option 2: Container Deployment (ECS/Fargate)

For SSR or dynamic features, deploy as a container:

1. Build Docker image
2. Push to ECR
3. Deploy to ECS/Fargate using CDK

## Architecture

```
┌─────────────────────────────────────────┐
│         Web App (React/Next.js)         │
├─────────────────────────────────────────┤
│                                         │
│  ┌──────────────┐  ┌─────────────────┐ │
│  │ WebSocket    │  │ Call Session    │ │
│  │ Client       │  │ Management      │ │
│  └──────────────┘  └─────────────────┘ │
│                                         │
│  ┌──────────────┐  ┌─────────────────┐ │
│  │ Transcription│  │ Insights Panel  │ │
│  │ Display      │  │                 │ │
│  └──────────────┘  └─────────────────┘ │
│                                         │
│  ┌──────────────────────────────────┐  │
│  │ Export (PDF/Text)                │  │
│  └──────────────────────────────────┘  │
└─────────────────────────────────────────┘
                    │
                    ▼
        ┌───────────────────────┐
        │ API Gateway WebSocket │
        └───────────────────────┘
```

## Components

### Core Components

- **CallSession**: Main call interface with transcription and insights
- **TranscriptionPanel**: Real-time transcription display
- **InsightsPanel**: AI-generated insights display
- **CallSummary**: Post-call summary and export

### UI Components

- **SessionHeader**: Call metadata display
- **SessionStatus**: Call status indicator
- **TicketInsight**: HaloPSA ticket information
- **KnowledgeInsight**: Confluence article suggestions

### Services

- **WebSocketClient**: WebSocket connection management
- **useWebSocket**: React hook for WebSocket integration
- **export-utils**: PDF and text export functionality

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `NEXT_PUBLIC_WEBSOCKET_URL` | WebSocket API Gateway URL | Yes |
| `NEXT_PUBLIC_OPERATOR_ID` | Operator identifier (dev only) | No |

## Testing

```bash
# Run tests (when implemented)
npm test

# Type checking
npm run type-check

# Linting
npm run lint
```

## Troubleshooting

### WebSocket Connection Issues

1. Verify `NEXT_PUBLIC_WEBSOCKET_URL` is correct
2. Check API Gateway WebSocket API is deployed
3. Verify CORS settings if applicable
4. Check browser console for connection errors

### Build Issues

1. Clear `.next` directory: `rm -rf .next`
2. Clear node_modules: `rm -rf node_modules && npm install`
3. Check TypeScript errors: `npm run type-check`

### Export Issues

1. Ensure jsPDF is installed: `npm install jspdf`
2. Check browser console for errors
3. Verify session data is complete

## License

Proprietary - AgentCore Service Desk
