"""
Intent analysis for transcription events
"""

import logging
import re
from typing import List
import json

import boto3
from botocore.exceptions import ClientError

from .models import TranscriptionEvent, Intent, AgentContext
from .config import SupervisorAgentConfig


logger = logging.getLogger(__name__)


class IntentAnalyzer:
    """
    Analyzes transcription events to extract intent and keywords
    """
    
    # Keywords that indicate ticket lookup is needed
    TICKET_KEYWORDS = [
        'ticket', 'order', 'issue', 'problem', 'request',
        'status', 'pending', 'waiting', 'delivery', 'repair'
    ]
    
    # Keywords that indicate knowledge base search is needed
    KNOWLEDGE_KEYWORDS = [
        'how', 'what', 'why', 'when', 'where',
        'help', 'guide', 'instructions', 'tutorial',
        'setup', 'install', 'configure', 'fix', 'error'
    ]
    
    # Technical terms that might need knowledge base articles
    TECHNICAL_TERMS = [
        'laptop', 'computer', 'printer', 'monitor', 'keyboard',
        'mouse', 'software', 'application', 'program', 'system',
        'network', 'wifi', 'internet', 'email', 'password',
        'vpn', 'remote', 'access', 'login', 'account'
    ]
    
    # Priority indicators
    PRIORITY_KEYWORDS = {
        'critical': ['urgent', 'critical', 'emergency', 'down', 'broken', 'not working'],
        'high': ['important', 'asap', 'soon', 'quickly', 'priority'],
        'medium': ['need', 'want', 'would like', 'could you'],
        'low': ['when you can', 'no rush', 'whenever']
    }
    
    def __init__(self, config: SupervisorAgentConfig):
        """
        Initialize intent analyzer
        
        Args:
            config: Supervisor Agent configuration
        """
        self.config = config
        self.model_id = config.intent_analysis_model
        self.region = config.agentcore.region
        
        # Initialize Bedrock Runtime client for LLM-based analysis
        self.bedrock_runtime = boto3.client(
            'bedrock-runtime',
            region_name=self.region
        )
    
    def analyze_keywords(self, text: str) -> Intent:
        """
        Perform keyword-based intent analysis (fast, rule-based)
        
        Args:
            text: Transcription text to analyze
            
        Returns:
            Analyzed intent
        """
        text_lower = text.lower()
        
        # Extract keywords
        keywords = []
        
        # Check for technical terms
        for term in self.TECHNICAL_TERMS:
            if term in text_lower:
                keywords.append(term)
        
        # Check if ticket lookup is needed
        requires_ticket = any(
            keyword in text_lower for keyword in self.TICKET_KEYWORDS
        )
        
        # Check if knowledge base search is needed
        requires_knowledge = any(
            keyword in text_lower for keyword in self.KNOWLEDGE_KEYWORDS
        )
        
        # Determine priority
        priority = 'medium'
        for level, indicators in self.PRIORITY_KEYWORDS.items():
            if any(indicator in text_lower for indicator in indicators):
                priority = level
                break
        
        # Extract phone number if mentioned
        phone_pattern = r'\b\d{3}[-.]?\d{3}[-.]?\d{4}\b'
        phone_match = re.search(phone_pattern, text)
        client_phone = phone_match.group(0) if phone_match else None
        
        return Intent(
            requires_ticket_lookup=requires_ticket,
            requires_knowledge=requires_knowledge,
            keywords=keywords,
            summary=text[:200] if len(text) > 200 else text,
            priority=priority,
            client_phone=client_phone
        )
    
    async def analyze_with_llm(
        self,
        context: AgentContext,
        recent_events: List[TranscriptionEvent]
    ) -> Intent:
        """
        Perform LLM-based intent analysis (slower, more accurate)
        
        Args:
            context: Current agent context
            recent_events: Recent transcription events
            
        Returns:
            Analyzed intent
        """
        # Build conversation history
        conversation = "\n".join([
            f"{event.speaker}: {event.text}"
            for event in recent_events[-10:]  # Last 10 messages
        ])
        
        # Create prompt for intent analysis
        prompt = f"""Analyze the following customer service call transcription and extract:
1. Whether the customer needs ticket/order status lookup (true/false)
2. Whether the customer needs knowledge base articles or help documentation (true/false)
3. Key technical terms or issues mentioned
4. A brief summary of the customer's issue
5. Priority level (low/medium/high/critical)

Transcription:
{conversation}

Respond in JSON format:
{{
    "requires_ticket_lookup": boolean,
    "requires_knowledge": boolean,
    "keywords": [list of key terms],
    "summary": "brief summary",
    "priority": "low|medium|high|critical"
}}"""
        
        try:
            # Invoke Bedrock model
            response = self.bedrock_runtime.invoke_model(
                modelId=self.model_id,
                body=json.dumps({
                    'anthropic_version': 'bedrock-2023-05-31',
                    'max_tokens': 500,
                    'messages': [{
                        'role': 'user',
                        'content': prompt
                    }]
                })
            )
            
            # Parse response
            response_body = json.loads(response['body'].read())
            content = response_body.get('content', [{}])[0].get('text', '{}')
            
            # Extract JSON from response
            json_match = re.search(r'\{.*\}', content, re.DOTALL)
            if json_match:
                intent_data = json.loads(json_match.group(0))
                
                return Intent(
                    requires_ticket_lookup=intent_data.get('requires_ticket_lookup', False),
                    requires_knowledge=intent_data.get('requires_knowledge', False),
                    keywords=intent_data.get('keywords', []),
                    summary=intent_data.get('summary', ''),
                    priority=intent_data.get('priority', 'medium'),
                    client_phone=context.client_phone
                )
            else:
                logger.warning("Failed to extract JSON from LLM response, falling back to keyword analysis")
                return self.analyze_keywords(conversation)
            
        except ClientError as e:
            logger.error(f"Failed to invoke Bedrock model: {e}")
            # Fall back to keyword-based analysis
            return self.analyze_keywords(conversation)
        
        except json.JSONDecodeError as e:
            logger.error(f"Failed to parse LLM response: {e}")
            return self.analyze_keywords(conversation)
        
        except Exception as e:
            logger.error(f"Unexpected error in LLM analysis: {e}")
            return self.analyze_keywords(conversation)
    
    async def analyze(
        self,
        context: AgentContext,
        event: TranscriptionEvent,
        use_llm: bool = False
    ) -> Intent:
        """
        Analyze intent from transcription event
        
        Args:
            context: Current agent context
            event: New transcription event
            use_llm: Whether to use LLM-based analysis (slower but more accurate)
            
        Returns:
            Analyzed intent
        """
        if use_llm and len(context.recent_transcription) >= 3:
            # Use LLM for deeper analysis when we have enough context
            return await self.analyze_with_llm(context, context.recent_transcription)
        else:
            # Use fast keyword-based analysis
            return self.analyze_keywords(event.text)
