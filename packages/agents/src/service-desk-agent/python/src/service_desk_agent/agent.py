"""
Service Desk Agent implementation using Strands framework
"""

import asyncio
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime
import uuid

from .config import ServiceDeskAgentConfig
from .models import (
    ServiceDeskAgentRequest,
    ServiceDeskAgentResponse,
    TicketInfo
)
from .mcp_client import HaloPSAMCPClient


logger = logging.getLogger(__name__)


class ServiceDeskAgent:
    """
    Service Desk Agent for querying HaloPSA ticketing system
    
    This agent provides specialized capabilities for:
    - Querying tickets by phone number
    - Querying tickets by client name
    - Retrieving detailed ticket information
    - Searching tickets by keywords
    """
    
    def __init__(self, config: ServiceDeskAgentConfig):
        """
        Initialize Service Desk Agent
        
        Args:
            config: Agent configuration
        """
        self.config = config
        self.agent_name = config.agent_name
        self.agent_version = config.agent_version
        
        # Initialize MCP client
        self.mcp_client = HaloPSAMCPClient(config)
        
        # Configure logging
        logging.basicConfig(
            level=getattr(logging, config.log_level),
            format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
        )
        
        logger.info(f"Initialized {self.agent_name} v{self.agent_version}")
    
    async def process_request(
        self,
        request: ServiceDeskAgentRequest
    ) -> ServiceDeskAgentResponse:
        """
        Process a request from the Supervisor Agent
        
        Args:
            request: Service desk agent request
            
        Returns:
            Service desk agent response
        """
        request_id = str(uuid.uuid4())
        start_time = datetime.utcnow()
        
        logger.info(f"Processing request {request_id}: {request.action}")
        
        try:
            # Route to appropriate handler
            if request.action == "query_by_phone":
                tickets = await self.query_by_phone(
                    request.parameters.get("phone_number", "")
                )
            elif request.action == "query_by_name":
                tickets = await self.query_by_name(
                    request.parameters.get("client_name", "")
                )
            elif request.action == "get_ticket_details":
                ticket = await self.get_ticket_details(
                    request.parameters.get("ticket_id", "")
                )
                tickets = [ticket] if ticket else []
            elif request.action == "search_tickets":
                tickets = await self.search_tickets(
                    request.parameters.get("keywords", [])
                )
            else:
                raise ValueError(f"Unknown action: {request.action}")
            
            # Calculate execution time
            execution_time = (datetime.utcnow() - start_time).total_seconds()
            
            return ServiceDeskAgentResponse(
                request_id=request_id,
                timestamp=datetime.utcnow().isoformat(),
                success=True,
                tickets=tickets,
                metadata={
                    "execution_time_seconds": execution_time,
                    "action": request.action,
                    "agent_name": self.agent_name,
                    "agent_version": self.agent_version
                }
            )
            
        except Exception as e:
            logger.error(f"Request {request_id} failed: {e}", exc_info=True)
            
            execution_time = (datetime.utcnow() - start_time).total_seconds()
            
            return ServiceDeskAgentResponse(
                request_id=request_id,
                timestamp=datetime.utcnow().isoformat(),
                success=False,
                tickets=[],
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
    
    async def query_by_phone(self, phone_number: str) -> List[TicketInfo]:
        """
        Query tickets by client phone number
        
        Args:
            phone_number: Client phone number
            
        Returns:
            List of tickets associated with the phone number
        """
        if not phone_number:
            logger.warning("query_by_phone called with empty phone number")
            return []
        
        logger.info(f"Querying tickets for phone: {phone_number}")
        
        try:
            tickets = await self.mcp_client.query_tickets_by_phone(phone_number)
            
            # Filter for open tickets only
            open_tickets = [
                ticket for ticket in tickets
                if ticket.status in ["open", "in_progress", "pending"]
            ]
            
            logger.info(f"Found {len(open_tickets)} open tickets for {phone_number}")
            return open_tickets
            
        except Exception as e:
            logger.error(f"Failed to query tickets by phone: {e}")
            raise
    
    async def query_by_name(self, client_name: str) -> List[TicketInfo]:
        """
        Query tickets by client name
        
        Args:
            client_name: Client name
            
        Returns:
            List of tickets associated with the client
        """
        if not client_name:
            logger.warning("query_by_name called with empty client name")
            return []
        
        logger.info(f"Querying tickets for client: {client_name}")
        
        try:
            tickets = await self.mcp_client.query_tickets_by_name(client_name)
            
            # Filter for open tickets only
            open_tickets = [
                ticket for ticket in tickets
                if ticket.status in ["open", "in_progress", "pending"]
            ]
            
            logger.info(f"Found {len(open_tickets)} open tickets for {client_name}")
            return open_tickets
            
        except Exception as e:
            logger.error(f"Failed to query tickets by name: {e}")
            raise
    
    async def get_ticket_details(self, ticket_id: str) -> Optional[TicketInfo]:
        """
        Get detailed information about a specific ticket
        
        Args:
            ticket_id: Ticket identifier
            
        Returns:
            Ticket information or None if not found
        """
        if not ticket_id:
            logger.warning("get_ticket_details called with empty ticket ID")
            return None
        
        logger.info(f"Getting details for ticket: {ticket_id}")
        
        try:
            ticket = await self.mcp_client.get_ticket_by_id(ticket_id)
            
            if ticket:
                logger.info(f"Retrieved ticket {ticket_id}: {ticket.issue_description[:50]}...")
            else:
                logger.warning(f"Ticket {ticket_id} not found")
            
            return ticket
            
        except Exception as e:
            logger.error(f"Failed to get ticket details: {e}")
            raise
    
    async def search_tickets(self, keywords: List[str]) -> List[TicketInfo]:
        """
        Search tickets by keywords
        
        Args:
            keywords: List of keywords to search for
            
        Returns:
            List of matching tickets
        """
        if not keywords:
            logger.warning("search_tickets called with empty keywords")
            return []
        
        logger.info(f"Searching tickets with keywords: {keywords}")
        
        try:
            tickets = await self.mcp_client.search_tickets(keywords)
            
            # Filter for open tickets and sort by priority
            open_tickets = [
                ticket for ticket in tickets
                if ticket.status in ["open", "in_progress", "pending"]
            ]
            
            # Sort by priority (critical > high > medium > low)
            priority_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
            open_tickets.sort(key=lambda t: priority_order.get(t.priority, 4))
            
            logger.info(f"Found {len(open_tickets)} open tickets matching keywords")
            return open_tickets
            
        except Exception as e:
            logger.error(f"Failed to search tickets: {e}")
            raise
