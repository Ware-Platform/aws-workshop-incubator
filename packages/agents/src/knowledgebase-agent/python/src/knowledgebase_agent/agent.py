"""
Knowledgebase Agent implementation using Strands framework
"""

import asyncio
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime
import uuid

from .config import KnowledgebaseAgentConfig
from .models import (
    KnowledgebaseAgentRequest,
    KnowledgebaseAgentResponse,
    KnowledgeArticle
)
from .mcp_client import ConfluenceMCPClient


logger = logging.getLogger(__name__)


class KnowledgebaseAgent:
    """
    Knowledgebase Agent for querying Confluence knowledge base
    
    This agent provides specialized capabilities for:
    - Searching articles by keywords
    - Retrieving detailed article content
    - Finding related articles
    - Ranking results by relevance
    """
    
    def __init__(self, config: KnowledgebaseAgentConfig):
        """
        Initialize Knowledgebase Agent
        
        Args:
            config: Agent configuration
        """
        self.config = config
        self.agent_name = config.agent_name
        self.agent_version = config.agent_version
        
        # Initialize MCP client
        self.mcp_client = ConfluenceMCPClient(config)
        
        # Configure logging
        logging.basicConfig(
            level=getattr(logging, config.log_level),
            format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
        )
        
        logger.info(f"Initialized {self.agent_name} v{self.agent_version}")
    
    async def process_request(
        self,
        request: KnowledgebaseAgentRequest
    ) -> KnowledgebaseAgentResponse:
        """
        Process a request from the Supervisor Agent
        
        Args:
            request: Knowledgebase agent request
            
        Returns:
            Knowledgebase agent response
        """
        request_id = str(uuid.uuid4())
        start_time = datetime.utcnow()
        
        logger.info(f"Processing request {request_id}: {request.action}")
        
        try:
            # Route to appropriate handler
            if request.action == "search":
                articles = await self.search(
                    query=request.parameters.get("query", ""),
                    category=request.parameters.get("category"),
                    limit=request.parameters.get("limit")
                )
            elif request.action == "get_article":
                article = await self.get_article(
                    request.parameters.get("article_id", "")
                )
                articles = [article] if article else []
            elif request.action == "get_related":
                articles = await self.get_related(
                    article_id=request.parameters.get("article_id", ""),
                    limit=request.parameters.get("limit")
                )
            else:
                raise ValueError(f"Unknown action: {request.action}")
            
            # Calculate execution time
            execution_time = (datetime.utcnow() - start_time).total_seconds()
            
            return KnowledgebaseAgentResponse(
                request_id=request_id,
                timestamp=datetime.utcnow().isoformat(),
                success=True,
                articles=articles,
                metadata={
                    "execution_time_seconds": execution_time,
                    "action": request.action,
                    "agent_name": self.agent_name,
                    "agent_version": self.agent_version,
                    "results_count": len(articles)
                }
            )
            
        except Exception as e:
            logger.error(f"Request {request_id} failed: {e}", exc_info=True)
            
            execution_time = (datetime.utcnow() - start_time).total_seconds()
            
            return KnowledgebaseAgentResponse(
                request_id=request_id,
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                articles=[],
                error={
                    "code": type(e).__name__,
                    "message": str(e)
                },
                metadata={
                    "execution_time_seconds": execution_time,
                    "action": request.action,
                    "agent_name": self.agent_name,
                    "agent_version": self.agent_version
                }
            )
    
    async def search(
        self,
        query: str,
        category: Optional[str] = None,
        limit: Optional[int] = None
    ) -> List[KnowledgeArticle]:
        """
        Search knowledge base articles by keywords
        
        This method:
        1. Processes the search query to extract keywords
        2. Searches Confluence via MCP client
        3. Ranks results by relevance
        4. Returns top N results (default: 5)
        
        Args:
            query: Search query string
            category: Optional category/space filter
            limit: Maximum number of results
            
        Returns:
            List of ranked knowledge articles
        """
        if not query:
            logger.warning("search called with empty query")
            return []
        
        logger.info(f"Searching knowledge base for: {query}")
        
        try:
            # Use configured max_results if limit not specified
            result_limit = limit or self.config.confluence.max_results
            
            # Search via MCP client (includes keyword processing and ranking)
            articles = await self.mcp_client.search_articles(
                query=query,
                category=category,
                limit=result_limit
            )
            
            # Filter and sort by relevance score
            filtered_articles = [
                article for article in articles
                if article.relevance_score > 0.1  # Minimum relevance threshold
            ]
            
            # Sort by relevance (already sorted by MCP client, but ensure)
            filtered_articles.sort(key=lambda a: a.relevance_score, reverse=True)
            
            # Return top N results
            top_articles = filtered_articles[:result_limit]
            
            logger.info(
                f"Found {len(top_articles)} relevant articles "
                f"(filtered from {len(articles)} total)"
            )
            
            return top_articles
            
        except Exception as e:
            logger.error(f"Failed to search knowledge base: {e}")
            raise
    
    async def get_article(self, article_id: str) -> Optional[KnowledgeArticle]:
        """
        Get detailed information about a specific article
        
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
            article = await self.mcp_client.get_article(article_id)
            
            if article:
                logger.info(f"Retrieved article: {article.title}")
            else:
                logger.warning(f"Article {article_id} not found")
            
            return article
            
        except Exception as e:
            logger.error(f"Failed to get article: {e}")
            raise
    
    async def get_related(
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
            logger.warning("get_related called with empty article ID")
            return []
        
        logger.info(f"Getting related articles for: {article_id}")
        
        try:
            result_limit = limit or self.config.confluence.max_results
            
            articles = await self.mcp_client.get_related_articles(
                article_id=article_id,
                limit=result_limit
            )
            
            logger.info(f"Found {len(articles)} related articles")
            return articles
            
        except Exception as e:
            logger.error(f"Failed to get related articles: {e}")
            raise
