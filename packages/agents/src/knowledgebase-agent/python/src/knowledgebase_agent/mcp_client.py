"""
Confluence MCP Client wrapper for AgentCore Gateway integration
"""

import asyncio
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime
import json
import re

import boto3
from botocore.exceptions import ClientError

from .models import ConfluenceArticle, KnowledgeArticle
from .config import KnowledgebaseAgentConfig


logger = logging.getLogger(__name__)


class ConfluenceMCPClient:
    """
    Client for interacting with Confluence MCP Server via AgentCore Gateway
    """
    
    def __init__(self, config: KnowledgebaseAgentConfig):
        """
        Initialize Confluence MCP client
        
        Args:
            config: Knowledgebase Agent configuration
        """
        self.config = config
        self.gateway_endpoint = config.agentcore.gateway_endpoint
        self.identity_endpoint = config.agentcore.identity_endpoint
        self.mcp_server_name = config.confluence.mcp_server_name
        self.timeout = config.confluence.timeout_seconds
        self.max_retries = config.confluence.max_retries
        self.max_results = config.confluence.max_results
        
        # Initialize AWS clients
        self.agentcore_gateway = boto3.client(
            'bedrock-agent-runtime',
            region_name=config.agentcore.region
        )
        self.agentcore_identity = boto3.client(
            'bedrock-agent',
            region_name=config.agentcore.region
        )
        
        # Rate limiting
        self.rate_limit = config.confluence.rate_limit_per_second
        self._last_request_time = 0.0
        self._request_lock = asyncio.Lock()
    
    async def _get_credentials(self) -> Dict[str, str]:
        """
        Retrieve Confluence credentials from AgentCore Identity
        
        Returns:
            Dictionary containing API credentials
        """
        try:
            response = self.agentcore_identity.get_agent_knowledge_base(
                agentId=self.mcp_server_name
            )
            
            # Extract credentials from token vault
            credentials = response.get('credentials', {})
            return credentials
            
        except ClientError as e:
            logger.error(f"Failed to retrieve credentials from AgentCore Identity: {e}")
            raise
    
    async def _rate_limit_wait(self):
        """Apply rate limiting between requests"""
        async with self._request_lock:
            current_time = asyncio.get_event_loop().time()
            time_since_last = current_time - self._last_request_time
            min_interval = 1.0 / self.rate_limit
            
            if time_since_last < min_interval:
                await asyncio.sleep(min_interval - time_since_last)
            
            self._last_request_time = asyncio.get_event_loop().time()
    
    async def _invoke_mcp_tool(
        self,
        tool_name: str,
        parameters: Dict[str, Any],
        retry_count: int = 0
    ) -> Dict[str, Any]:
        """
        Invoke a tool on the Confluence MCP server via AgentCore Gateway
        
        Args:
            tool_name: Name of the MCP tool to invoke
            parameters: Parameters for the tool
            retry_count: Current retry attempt
            
        Returns:
            Response from the MCP server
            
        Raises:
            Exception: If the request fails after all retries
        """
        await self._rate_limit_wait()
        
        try:
            # Get credentials
            credentials = await self._get_credentials()
            
            # Invoke tool via AgentCore Gateway
            response = self.agentcore_gateway.invoke_agent(
                agentId=self.mcp_server_name,
                agentAliasId='LATEST',
                sessionId=f"knowledgebase-{datetime.utcnow().isoformat()}",
                inputText=json.dumps({
                    'tool': tool_name,
                    'parameters': parameters
                }),
                enableTrace=True
            )
            
            # Parse response
            result = self._parse_mcp_response(response)
            return result
            
        except ClientError as e:
            error_code = e.response.get('Error', {}).get('Code', '')
            
            # Handle rate limiting
            if error_code == 'ThrottlingException' and retry_count < self.max_retries:
                wait_time = 2 ** retry_count  # Exponential backoff
                logger.warning(f"Rate limited, retrying in {wait_time}s...")
                await asyncio.sleep(wait_time)
                return await self._invoke_mcp_tool(tool_name, parameters, retry_count + 1)
            
            # Handle temporary errors
            if error_code in ['ServiceUnavailable', 'InternalServerError'] and retry_count < self.max_retries:
                wait_time = 2 ** retry_count
                logger.warning(f"Service error, retrying in {wait_time}s...")
                await asyncio.sleep(wait_time)
                return await self._invoke_mcp_tool(tool_name, parameters, retry_count + 1)
            
            logger.error(f"MCP tool invocation failed: {e}")
            raise
    
    def _parse_mcp_response(self, response: Dict[str, Any]) -> Dict[str, Any]:
        """
        Parse response from AgentCore Gateway
        
        Args:
            response: Raw response from Gateway
            
        Returns:
            Parsed response data
        """
        # Extract completion from streaming response
        completion = response.get('completion', [])
        
        if not completion:
            return {}
        
        # Parse the completion text as JSON
        try:
            result = json.loads(completion[0].get('text', '{}'))
            return result
        except json.JSONDecodeError:
            logger.error("Failed to parse MCP response as JSON")
            return {}
    
    def _calculate_relevance_score(
        self,
        article: ConfluenceArticle,
        keywords: List[str]
    ) -> float:
        """
        Calculate relevance score for an article based on keywords
        
        Args:
            article: Confluence article
            keywords: Search keywords
            
        Returns:
            Relevance score between 0.0 and 1.0
        """
        if not keywords:
            return 0.5
        
        # Combine title and excerpt for scoring
        text = f"{article.title} {article.excerpt or ''}".lower()
        
        # Count keyword matches
        matches = 0
        total_keywords = len(keywords)
        
        for keyword in keywords:
            keyword_lower = keyword.lower()
            # Count occurrences (title matches count double)
            title_matches = article.title.lower().count(keyword_lower) * 2
            excerpt_matches = (article.excerpt or "").lower().count(keyword_lower)
            matches += title_matches + excerpt_matches
        
        # Normalize score
        if matches == 0:
            return 0.1
        
        # Score based on match density
        score = min(1.0, matches / (total_keywords * 3))
        return score
    
    def _rank_articles(
        self,
        articles: List[ConfluenceArticle],
        keywords: List[str]
    ) -> List[KnowledgeArticle]:
        """
        Rank articles by relevance and convert to KnowledgeArticle
        
        Args:
            articles: List of Confluence articles
            keywords: Search keywords
            
        Returns:
            Sorted list of KnowledgeArticle objects
        """
        # Calculate relevance scores
        scored_articles = []
        for article in articles:
            score = self._calculate_relevance_score(article, keywords)
            knowledge_article = article.to_knowledge_article(relevance_score=score)
            scored_articles.append(knowledge_article)
        
        # Sort by relevance score (descending)
        scored_articles.sort(key=lambda a: a.relevance_score, reverse=True)
        
        # Return top N results
        return scored_articles[:self.max_results]
    
    async def search_articles(
        self,
        query: str,
        category: Optional[str] = None,
        limit: Optional[int] = None
    ) -> List[KnowledgeArticle]:
        """
        Search Confluence knowledge base by keywords
        
        Args:
            query: Search query string
            category: Optional category/space filter
            limit: Maximum number of results (defaults to config max_results)
            
        Returns:
            List of ranked knowledge articles
        """
        if not query:
            logger.warning("search_articles called with empty query")
            return []
        
        # Extract keywords from query
        keywords = self._extract_keywords(query)
        logger.info(f"Searching Confluence for: {keywords}")
        
        try:
            # Build search parameters
            parameters = {
                'query': query,
                'limit': limit or self.max_results * 2  # Request more for better ranking
            }
            
            if category:
                parameters['space'] = category
            
            # Invoke MCP tool
            response = await self._invoke_mcp_tool(
                tool_name='search_content',
                parameters=parameters
            )
            
            articles_data = response.get('results', [])
            
            # Convert to ConfluenceArticle objects
            articles = []
            for article_data in articles_data:
                try:
                    article = ConfluenceArticle(**article_data)
                    articles.append(article)
                except Exception as e:
                    logger.warning(f"Failed to parse article: {e}")
                    continue
            
            # Rank and filter articles
            ranked_articles = self._rank_articles(articles, keywords)
            
            logger.info(f"Found {len(ranked_articles)} relevant articles")
            return ranked_articles
            
        except Exception as e:
            logger.error(f"Failed to search articles: {e}")
            return []
    
    async def get_article(self, article_id: str) -> Optional[KnowledgeArticle]:
        """
        Get detailed article content by ID
        
        Args:
            article_id: Article identifier
            
        Returns:
            Knowledge article or None if not found
        """
        if not article_id:
            logger.warning("get_article called with empty article ID")
            return None
        
        logger.info(f"Getting article: {article_id}")
        
        try:
            response = await self._invoke_mcp_tool(
                tool_name='get_content',
                parameters={'content_id': article_id}
            )
            
            article_data = response.get('content')
            if not article_data:
                logger.warning(f"Article {article_id} not found")
                return None
            
            article = ConfluenceArticle(**article_data)
            knowledge_article = article.to_knowledge_article(relevance_score=1.0)
            
            logger.info(f"Retrieved article: {article.title}")
            return knowledge_article
            
        except Exception as e:
            logger.error(f"Failed to get article: {e}")
            return None
    
    async def get_related_articles(
        self,
        article_id: str,
        limit: Optional[int] = None
    ) -> List[KnowledgeArticle]:
        """
        Get related articles for a given article
        
        Args:
            article_id: Article identifier
            limit: Maximum number of results
            
        Returns:
            List of related articles
        """
        if not article_id:
            logger.warning("get_related_articles called with empty article ID")
            return []
        
        logger.info(f"Getting related articles for: {article_id}")
        
        try:
            response = await self._invoke_mcp_tool(
                tool_name='get_related_content',
                parameters={
                    'content_id': article_id,
                    'limit': limit or self.max_results
                }
            )
            
            articles_data = response.get('results', [])
            
            # Convert to KnowledgeArticle objects
            articles = []
            for article_data in articles_data:
                try:
                    article = ConfluenceArticle(**article_data)
                    knowledge_article = article.to_knowledge_article(relevance_score=0.7)
                    articles.append(knowledge_article)
                except Exception as e:
                    logger.warning(f"Failed to parse related article: {e}")
                    continue
            
            logger.info(f"Found {len(articles)} related articles")
            return articles[:limit or self.max_results]
            
        except Exception as e:
            logger.error(f"Failed to get related articles: {e}")
            return []
    
    def _extract_keywords(self, query: str) -> List[str]:
        """
        Extract keywords from search query
        
        Args:
            query: Search query string
            
        Returns:
            List of keywords
        """
        # Remove common stop words
        stop_words = {
            'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from',
            'has', 'he', 'in', 'is', 'it', 'its', 'of', 'on', 'that', 'the',
            'to', 'was', 'will', 'with', 'how', 'what', 'when', 'where', 'who'
        }
        
        # Split and clean
        words = re.findall(r'\b\w+\b', query.lower())
        keywords = [w for w in words if w not in stop_words and len(w) > 2]
        
        return keywords
