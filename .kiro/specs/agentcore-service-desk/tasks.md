# Implementation Plan

- [x] 1. Set up project structure and AWS CDK infrastructure foundation
  - Create monorepo structure with separate packages for agents, lambdas, and web app
  - Initialize AWS CDK project with TypeScript
  - Configure CDK stacks for different environments (dev, staging, prod)
  - Set up shared TypeScript types package for interfaces used across components
  - _Requirements: 1.1, 2.1, 5.1, 8.1_

- [x] 2. Implement core data models and TypeScript interfaces
  - Create TypeScript interfaces for CallSession, TranscriptionEvent, InsightData
  - Create TypeScript interfaces for AgentContext, SubAgentResponse
  - Create TypeScript interfaces for TicketInfo, KnowledgeArticle
  - Create TypeScript interfaces for WebSocket messages and API contracts
  - Export all interfaces from shared types package
  - _Requirements: 1.1, 1.3, 2.1, 3.1, 4.1, 5.2, 5.3_

- [x] 3. Deploy Amazon Connect instance and configure call flow
  - Create CDK construct for Amazon Connect instance
  - Configure phone number (DID or toll-free)
  - Create contact flow that routes calls to Operators
  - Configure audio streaming to Amazon Transcribe
  - Set up contact flow to trigger Lambda on call answer
  - _Requirements: 1.1, 2.1, 8.1_

- [x] 4. Implement Amazon Transcribe integration for real-time transcription
  - Create CDK construct for Transcribe Call Analytics configuration
  - Implement Lambda function to receive audio stream from Connect
  - Implement streaming transcription handler with speaker diarization
  - Create TranscriptionEvent formatter with speaker identification
  - Configure custom vocabulary for technical terms (laptop, ticket, etc.)
  - _Requirements: 1.2, 1.3, 2.1, 8.3_

- [x] 5. Build WebSocket API infrastructure with API Gateway and Lambda
- [x] 5.1 Create API Gateway WebSocket API with CDK
  - Define WebSocket routes ($connect, $disconnect, $default)
  - Configure Lambda integrations for each route
  - Set up DynamoDB table for connection management
  - _Requirements: 1.1, 5.1, 8.2_

- [x] 5.2 Implement Session Manager Lambda function
  - Create handler for session start/end events
  - Implement connection ID to session ID mapping
  - Store active sessions in DynamoDB
  - Create session cleanup logic for ended calls
  - _Requirements: 1.1, 1.5, 8.1, 8.2, 8.4_

- [x] 5.3 Implement Event Router Lambda function
  - Create handler to receive transcription events from Transcribe
  - Route events to Supervisor Agent via AgentCore Runtime API
  - Handle event batching for efficiency
  - Implement error handling and retry logic
  - _Requirements: 2.1, 2.2, 8.3_

- [x] 5.4 Implement Insights Publisher Lambda function
  - Create handler to receive agent responses
  - Format insights for Web App display
  - Publish insights to WebSocket connections via API Gateway
  - Implement message queuing for offline connections
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 6. Configure Amazon Bedrock AgentCore services
- [x] 6.1 Set up AgentCore Memory configuration
  - Create CDK construct for AgentCore Memory
  - Configure short-term memory settings (retention: session duration)
  - Configure long-term memory settings (retention: 90 days)
  - Set up memory encryption with AWS KMS
  - _Requirements: 2.5, 6.1, 6.2, 6.3, 6.4, 6.5_

- [x] 6.2 Set up AgentCore Identity for MCP server credentials
  - Create CDK construct for AgentCore Identity
  - Configure token vault for HaloPSA credentials
  - Configure token vault for Confluence credentials
  - Set up IAM roles for agent access to Identity service
  - _Requirements: 3.5, 4.5, 7.5_

- [x] 6.3 Set up AgentCore Gateway for MCP server integration
  - Create CDK construct for AgentCore Gateway
  - Register HaloPSA MCP server endpoint
  - Register Confluence MCP server endpoint
  - Configure authentication for each MCP server
  - _Requirements: 3.1, 4.1, 7.1_

- [x] 6.4 Configure AgentCore Observability
  - Enable AgentCore Observability for all agents
  - Create CloudWatch dashboard for agent metrics
  - Configure X-Ray tracing for agent invocations
  - Set up alarms for agent errors and latency
  - _Requirements: 7.4_

- [-] 7. Implement Supervisor Agent using Strands framework
- [x] 7.1 Create Supervisor Agent project structure
  - Initialize Python project for Strands agent
  - Install Strands framework and dependencies
  - Create agent configuration file
  - Set up AgentCore Runtime deployment configuration
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 7.2 Implement core Supervisor Agent logic
  - Create SupervisorAgent class extending Strands Agent
  - Implement process_transcription method
  - Implement intent analysis logic (keyword extraction, issue classification)
  - Implement sub-agent delegation logic
  - Integrate with AgentCore Memory for context storage
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 6.2, 6.3_

- [ ] 7.3 Implement sub-agent registry and dynamic routing
  - Create SubAgentRegistry class
  - Implement agent registration method
  - Implement agent selection logic based on intent
  - Create configuration file for sub-agent definitions
  - _Requirements: 7.1, 7.2, 7.3_

- [ ] 7.4 Implement error handling and graceful degradation
  - Create error handling wrapper for sub-agent calls
  - Implement retry logic with exponential backoff
  - Implement fallback responses when sub-agents fail
  - Create error notification messages for Web App
  - _Requirements: 7.4, 7.5_

- [ ] 7.5 Deploy Supervisor Agent to AgentCore Runtime
  - Create deployment package with dependencies
  - Configure AgentCore Runtime with CDK
  - Set up environment variables for Memory and Gateway endpoints
  - Configure IAM permissions for agent execution
  - _Requirements: 2.1, 6.1, 6.2, 6.3_

- [x] 8. Implement Service Desk Agent (Ticket Agent)
- [x] 8.1 Create Service Desk Agent project structure
  - Initialize Python project for Strands agent
  - Install Strands framework and HaloPSA client dependencies
  - Create agent configuration file
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 8.2 Implement HaloPSA MCP client integration
  - Create HaloPSA MCP client wrapper
  - Implement authentication using AgentCore Identity
  - Implement ticket query methods (by phone, by name, by ID)
  - Implement ticket search by keywords
  - Handle API errors and rate limiting
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 8.3 Implement Service Desk Agent logic
  - Create ServiceDeskAgent class extending Strands Agent
  - Implement query_by_phone method
  - Implement query_by_name method
  - Implement get_ticket_details method
  - Implement search_tickets method
  - Format responses as TicketInfo objects
  - _Requirements: 3.1, 3.2, 3.3, 3.4_

- [x] 8.4 Deploy Service Desk Agent to AgentCore Runtime
  - Create deployment package with dependencies
  - Configure AgentCore Runtime with CDK
  - Register agent with AgentCore Gateway
  - Configure IAM permissions for HaloPSA MCP server access
  - _Requirements: 3.1, 7.1, 7.2_

- [ ] 9. Implement Knowledgebase Agent
- [ ] 9.1 Create Knowledgebase Agent project structure
  - Initialize Python project for Strands agent
  - Install Strands framework and Confluence client dependencies
  - Create agent configuration file
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

- [ ] 9.2 Implement Confluence MCP client integration
  - Create Confluence MCP client wrapper
  - Implement authentication using AgentCore Identity
  - Implement article search method
  - Implement article retrieval method
  - Implement relevance ranking logic
  - Handle API errors and rate limiting
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

- [ ] 9.3 Implement Knowledgebase Agent logic
  - Create KnowledgebaseAgent class extending Strands Agent
  - Implement search method with keyword processing
  - Implement get_article method
  - Implement result ranking and filtering (top 5 results)
  - Format responses as KnowledgeArticle objects
  - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [ ] 9.4 Deploy Knowledgebase Agent to AgentCore Runtime
  - Create deployment package with dependencies
  - Configure AgentCore Runtime with CDK
  - Register agent with AgentCore Gateway
  - Configure IAM permissions for Confluence MCP server access
  - _Requirements: 4.1, 7.1, 7.2_

- [-] 10. Build Web App frontend with React/Next.js
- [x] 10.1 Initialize Next.js project and configure dependencies
  - Create Next.js project with TypeScript
  - Install dependencies (WebSocket client, TailwindCSS, UI components)
  - Configure TailwindCSS for styling
  - Set up environment variables for API Gateway WebSocket URL
  - _Requirements: 1.1, 5.1, 8.2_

- [x] 10.2 Implement WebSocket connection manager
  - Create WebSocket client service
  - Implement connection/reconnection logic
  - Implement message parsing and routing
  - Handle connection state management
  - _Requirements: 1.1, 1.2, 5.1, 8.2_

- [x] 10.3 Create call session UI components
  - Create CallSession component for session display
  - Create SessionHeader component showing client phone and operator
  - Create SessionStatus component for call state
  - Implement session start/end handlers
  - _Requirements: 1.1, 8.1, 8.2, 8.4_

- [x] 10.4 Create transcription display component
  - Create TranscriptionPanel component
  - Implement real-time transcription updates
  - Create speaker distinction styling (Client vs Operator)
  - Implement auto-scroll to latest transcription
  - Create scrollable history view
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [x] 10.5 Create insights panel component
  - Create InsightsPanel component
  - Create TicketInsight component for ticket display
  - Create KnowledgeInsight component for article display
  - Implement visual distinction between insight types
  - Implement real-time insight updates
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 10.6 Implement call summary and export functionality
  - Create CallSummary component for ended calls
  - Implement export to PDF functionality
  - Implement export to text functionality
  - Create summary view with complete transcription and insights
  - _Requirements: 1.5, 8.4, 8.5_

- [-] 10.7 Deploy Web App to AWS
  - Configure Next.js for static export or SSR
  - Create CDK construct for S3 + CloudFront (static) or ECS/Fargate (SSR)
  - Set up CI/CD pipeline for Web App deployment
  - Configure custom domain and SSL certificate
  - _Requirements: 1.1, 8.2_

- [ ] 11. Implement end-to-end integration and orchestration
- [ ] 11.1 Connect Amazon Connect to Transcribe and Lambda
  - Update Connect contact flow to invoke Session Manager Lambda
  - Configure audio streaming to Transcribe with session metadata
  - Test call flow from phone call to transcription
  - _Requirements: 1.1, 2.1, 8.1_

- [ ] 11.2 Connect Transcribe to Supervisor Agent
  - Update Event Router Lambda to invoke Supervisor Agent
  - Pass transcription events with session context
  - Implement event batching for efficiency
  - _Requirements: 2.1, 2.2, 8.3_

- [ ] 11.3 Connect Supervisor Agent to Sub-Agents
  - Register Service Desk Agent in Supervisor Agent registry
  - Register Knowledgebase Agent in Supervisor Agent registry
  - Test sub-agent invocation and response handling
  - _Requirements: 2.3, 2.4, 7.1, 7.2_

- [ ] 11.4 Connect agents to Web App via WebSocket
  - Update Insights Publisher Lambda to receive agent responses
  - Implement WebSocket message publishing
  - Test end-to-end flow from transcription to UI display
  - _Requirements: 5.1, 5.5, 8.3_

- [ ] 12. Implement monitoring, logging, and observability
- [ ] 12.1 Set up CloudWatch dashboards
  - Create dashboard for call metrics (total calls, duration, concurrent sessions)
  - Create dashboard for transcription metrics (latency, error rate)
  - Create dashboard for agent metrics (invocations, success rate, response time)
  - Create dashboard for cost tracking (token usage, API calls)
  - _Requirements: 7.4_

- [ ] 12.2 Configure CloudWatch alarms
  - Create alarm for Transcribe service errors
  - Create alarm for AgentCore Runtime errors
  - Create alarm for MCP server unavailability
  - Create alarm for high latency (>5 seconds end-to-end)
  - _Requirements: 7.4_

- [ ] 12.3 Implement structured logging
  - Add structured logging to all Lambda functions
  - Add logging to Supervisor Agent for intent analysis
  - Add logging to sub-agents for MCP server calls
  - Configure log retention policies (90 days)
  - _Requirements: 7.4_

- [ ] 13. Implement security and compliance features
- [ ] 13.1 Set up AWS Cognito for Operator authentication
  - Create Cognito User Pool for Operators
  - Configure user groups and permissions
  - Integrate Cognito with Web App
  - Implement JWT token validation in API Gateway
  - _Requirements: 8.2_

- [ ] 13.2 Configure encryption and data protection
  - Enable KMS encryption for AgentCore Memory
  - Enable encryption for DynamoDB tables
  - Configure S3 bucket encryption for call recordings (if stored)
  - Implement TLS 1.3 for all API endpoints
  - _Requirements: 6.1_

- [ ] 13.3 Implement data retention and deletion policies
  - Create Lambda function for automated data cleanup
  - Configure retention period for transcriptions (90 days)
  - Configure retention period for AgentCore Memory (90 days)
  - Implement GDPR-compliant deletion API
  - _Requirements: 1.5, 6.5_

- [ ] 13.4 Set up audit logging with CloudTrail
  - Enable CloudTrail for all API calls
  - Configure CloudTrail log delivery to S3
  - Create CloudWatch Insights queries for audit reports
  - _Requirements: 7.4_

- [ ] 14. Create deployment documentation and runbooks
  - Write deployment guide for AWS CDK stacks
  - Document environment variable configuration
  - Create runbook for common operational tasks
  - Document MCP server setup and configuration
  - Create troubleshooting guide for common issues
  - _Requirements: 7.3, 7.5_
