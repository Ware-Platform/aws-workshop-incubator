# Requirements Document

## Introduction

This document specifies the requirements for an AWS AgentCore-powered service desk system that enables real-time call handling with intelligent agent orchestration. The system provides Operators with a browser-based UI displaying live call transcriptions while a Supervisor Agent leverages multiple specialized sub-agents to retrieve ticket information from HaloPSA and knowledge base articles from Confluence, maintaining persistent memory across agent interactions.

## Glossary

- **Client**: The person calling in with a support problem or question
- **Operator**: The human employee who answers incoming support calls and uses the Web App to assist the Client
- **Supervisor Agent**: The primary AWS AgentCore agent that orchestrates the call handling process, maintains conversation context, and delegates tasks to specialized sub-agents
- **Service Desk Agent**: A specialized AWS AgentCore agent that interfaces with HaloPSA MCP Server to retrieve and manage support tickets
- **Knowledgebase Agent**: A specialized AWS AgentCore agent that interfaces with Confluence MCP Server to retrieve knowledge base articles
- **Web App**: The browser-based application interface used by the Operator to view call transcriptions and agent-generated insights
- **HaloPSA MCP Server**: Model Context Protocol server providing access to HaloPSA ticketing system data
- **Confluence MCP Server**: Model Context Protocol server providing access to Confluence knowledge base content
- **AWS AgentCore**: AWS service providing persistent memory and orchestration capabilities for multi-agent systems
- **Call Transcription**: Real-time speech-to-text conversion of the ongoing phone call between the Client and Operator
- **Agent Context**: The accumulated information and conversation state maintained by the Supervisor Agent across sub-agent interactions

## Requirements

### Requirement 1

**User Story:** As an Operator, I want to see a live transcription of the current call in my browser, so that I can follow the conversation and see what the Client is saying in real-time

#### Acceptance Criteria

1. WHEN the Operator answers an incoming call, THE Web App SHALL display a new session with an empty transcription area
2. WHILE the call is active, THE Web App SHALL update the transcription display within 2 seconds of speech being detected
3. THE Web App SHALL display both Client speech and Operator speech with clear visual distinction
4. THE Web App SHALL maintain a scrollable history of the entire call transcription
5. WHEN the call ends, THE Web App SHALL preserve the complete transcription for review

### Requirement 2

**User Story:** As an Operator, I want the system to automatically analyze the Client and their issue when I answer the call, so that I can quickly access relevant information without manual searching

#### Acceptance Criteria

1. WHEN the Operator answers an incoming call, THE Supervisor Agent SHALL extract the Client phone number from the call metadata
2. WHEN the Client phone number is identified, THE Supervisor Agent SHALL initiate analysis of the Client identity and call context
3. THE Supervisor Agent SHALL delegate ticket lookup requests to the Service Desk Agent within 1 second of receiving Client information
4. THE Supervisor Agent SHALL delegate knowledge base searches to the Knowledgebase Agent when issue keywords are detected in the transcription
5. THE Supervisor Agent SHALL maintain Agent Context across all sub-agent interactions throughout the call duration

### Requirement 3

**User Story:** As a Supervisor Agent, I want to query the Service Desk Agent for existing tickets related to the Client, so that I can provide the Operator with relevant ticket status information

#### Acceptance Criteria

1. WHEN the Supervisor Agent requests ticket information, THE Service Desk Agent SHALL query the HaloPSA MCP Server using the Client phone number
2. THE Service Desk Agent SHALL return all open tickets associated with the Client within 3 seconds
3. WHEN matching tickets are found, THE Service Desk Agent SHALL include ticket number, issue description, status, and any pending orders in the response
4. IF no tickets are found for the Client phone number, THEN THE Service Desk Agent SHALL return an empty result set to the Supervisor Agent
5. THE Service Desk Agent SHALL handle HaloPSA MCP Server connection errors and return error status to the Supervisor Agent

### Requirement 4

**User Story:** As a Supervisor Agent, I want to query the Knowledgebase Agent for relevant articles based on the Client's issue, so that I can provide the Operator with potential solutions

#### Acceptance Criteria

1. WHEN the Supervisor Agent identifies issue keywords in the call transcription, THE Knowledgebase Agent SHALL query the Confluence MCP Server with those keywords
2. THE Knowledgebase Agent SHALL return up to 5 most relevant knowledge base articles within 3 seconds
3. THE Knowledgebase Agent SHALL include article title, summary, and direct link in each result
4. THE Knowledgebase Agent SHALL rank results by relevance to the identified issue keywords
5. IF no relevant articles are found, THEN THE Knowledgebase Agent SHALL return an empty result set to the Supervisor Agent

### Requirement 5

**User Story:** As an Operator, I want to see agent-generated insights and information displayed in the browser UI, so that I can provide informed responses to the Client

#### Acceptance Criteria

1. WHEN the Supervisor Agent receives information from sub-agents, THE Web App SHALL display the information in a dedicated insights panel within 1 second
2. THE Web App SHALL display ticket information including ticket numbers, status, and pending orders when available
3. THE Web App SHALL display knowledge base article suggestions with clickable links when available
4. THE Web App SHALL visually distinguish between different types of information (tickets, knowledge base, general insights)
5. THE Web App SHALL update the insights panel in real-time as new information becomes available during the call

### Requirement 6

**User Story:** As a Supervisor Agent, I want to use AWS AgentCore for persistent memory, so that I can maintain conversation context and agent state across multiple sub-agent interactions

#### Acceptance Criteria

1. WHEN a new call session begins, THE Supervisor Agent SHALL create a new AgentCore memory session with a unique session identifier
2. THE Supervisor Agent SHALL store all Client information, transcription excerpts, and sub-agent responses in the AgentCore memory session
3. WHEN delegating to sub-agents, THE Supervisor Agent SHALL provide relevant Agent Context from the AgentCore memory session
4. THE Supervisor Agent SHALL retrieve and update Agent Context from AgentCore memory with latency under 500 milliseconds
5. WHEN the call ends, THE Supervisor Agent SHALL persist the complete AgentCore memory session for post-call analysis

### Requirement 7

**User Story:** As a system administrator, I want the Supervisor Agent to orchestrate multiple sub-agents dynamically, so that new specialized agents can be added without modifying the core Supervisor Agent logic

#### Acceptance Criteria

1. THE Supervisor Agent SHALL maintain a registry of available sub-agents with their capabilities and MCP Server connections
2. WHEN the Supervisor Agent needs specialized information, THE Supervisor Agent SHALL select the appropriate sub-agent from the registry based on the information type
3. THE Supervisor Agent SHALL support adding new sub-agents to the registry without requiring Supervisor Agent code changes
4. THE Supervisor Agent SHALL handle sub-agent failures by logging errors and continuing operation with remaining sub-agents
5. WHERE a sub-agent is unavailable, THE Supervisor Agent SHALL inform the Web App that specific information cannot be retrieved

### Requirement 8

**User Story:** As an Operator, I want the system to handle the complete call lifecycle from answer to completion, so that I have a seamless experience throughout the call

#### Acceptance Criteria

1. WHEN an incoming call is received, THE Web App SHALL display a notification with the Client phone number
2. WHEN the Operator accepts the call, THE Web App SHALL transition to the active call view with transcription and insights panels
3. WHILE the call is active, THE Supervisor Agent SHALL continuously process transcription updates and trigger sub-agent queries as needed
4. WHEN the Operator ends the call, THE Web App SHALL display a call summary with complete transcription and all retrieved information
5. THE Web App SHALL provide an option to export the call summary and transcription after call completion
