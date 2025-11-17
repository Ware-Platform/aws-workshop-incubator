"""
Data models for Knowledgebase Agent
"""

from typing import Optional, Literal, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field


class KnowledgeArticle(BaseModel):
    """Knowledge base article information"""
    
    article_id: str = Field(description="Unique article identifier")
    title: str = Field(description="Article title")
    summary: str = Field(description="Article summary or excerpt")
    url: str = Field(description="Direct link to the article")
    category: str = Field(description="Article category or space")
    relevance_score: float = Field(
        description="Relevance score (0.0 to 1.0)",
        ge=0.0,
        le=1.0
    )
    last_updated: str = Field(description="Last update timestamp (ISO 8601)")


class KnowledgebaseAgentRequest(BaseModel):
    """Request to Knowledgebase Agent"""
    
    action: Literal[
        "search",
        "get_article",
        "get_related"
    ] = Field(description="Action to perform")
    
    parameters: Dict[str, Any] = Field(
        description="Parameters for the action"
    )
    
    context: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Additional context from Supervisor Agent"
    )
    
    timeout_seconds: int = Field(
        default=30,
        description="Timeout for the request"
    )


class KnowledgebaseAgentResponse(BaseModel):
    """Response from Knowledgebase Agent"""
    
    request_id: str = Field(description="Unique request identifier")
    timestamp: str = Field(description="ISO 8601 timestamp")
    success: bool = Field(description="Whether the request succeeded")
    
    articles: List[KnowledgeArticle] = Field(
        default_factory=list,
        description="List of articles returned"
    )
    
    error: Optional[Dict[str, str]] = Field(
        default=None,
        description="Error information if failed"
    )
    
    metadata: Dict[str, Any] = Field(
        default_factory=dict,
        description="Additional metadata (execution time, API calls, etc.)"
    )


class ConfluenceArticle(BaseModel):
    """Raw article data from Confluence API"""
    
    id: str
    title: str
    excerpt: Optional[str] = None
    space_key: str
    space_name: str
    url: str
    last_modified: str
    author: Optional[str] = None
    content: Optional[str] = None
    
    def to_knowledge_article(self, relevance_score: float = 0.5) -> KnowledgeArticle:
        """
        Convert Confluence article to KnowledgeArticle model
        
        Args:
            relevance_score: Calculated relevance score
            
        Returns:
            KnowledgeArticle instance
        """
        # Create summary from excerpt or truncated content
        summary = self.excerpt or ""
        if not summary and self.content:
            # Truncate content to first 200 characters
            summary = self.content[:200] + "..." if len(self.content) > 200 else self.content
        
        return KnowledgeArticle(
            article_id=self.id,
            title=self.title,
            summary=summary,
            url=self.url,
            category=self.space_name or self.space_key,
            relevance_score=relevance_score,
            last_updated=self.last_modified
        )
