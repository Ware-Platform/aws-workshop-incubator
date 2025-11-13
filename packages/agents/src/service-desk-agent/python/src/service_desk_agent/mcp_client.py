"""
HaloPSA MCP Client wrapper for AgentCore Gateway integration
"""

import asyncio
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime
import json

import boto3
from botocore.exceptions import ClientError

from .models import HaloPSATicket, TicketInfo, OrderInfo
from .config import ServiceDeskAgentConfig


logger = logging.getLogger(__name__)


class HaloPSAMCPClient:
    """
    Client for interacting with HaloPSA MCP Server via AgentCore Gateway
    """
    
    def __init__(self, config: ServiceDeskAgentConfig):
        """
        Initialize HaloPSA MCP client
        
        Args:
            config: Service Desk Agent configuration
        """
        self.config = config
        self.gateway_endpoint = config.agentcore.gateway_endpoint
        self.identity_endpoint = config.agentcore.identity_endpoint
        self.mcp_server_name = config.halopsa.mcp_server_name
        self.timeout = config.halopsa.timeout_seconds
        self.max_retries = config.halopsa.max_retries
        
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
        self.rate_limit = config.halopsa.rate_limit_per_second
        self._last_request_time = 0.0
        self._request_lock = asyncio.Lock()
    
    async def _get_credentials(self) -> Dict[str, str]:
        """
        Retrieve HaloPSA credentials from AgentCore Identity
        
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
        Invoke a tool on the HaloPSA MCP server via AgentCore Gateway
        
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
                sessionId=f"service-desk-{datetime.utcnow().isoformat()}",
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
    
    async def query_tickets_by_phone(self, phone_number: str) -> List[TicketInfo]:
        """
        Query tickets by client phone number
        
        Args:
            phone_number: Client phone number
            
        Returns:
            List of tickets associated with the phone number
        """
        try:
            response = await self._invoke_mcp_tool(
                tool_name='query_tickets_by_phone',
                parameters={'phone_number': phone_number}
            )
            
            tickets_data = response.get('tickets', [])
            tickets = [
                HaloPSATicket(**ticket).to_ticket_info()
                for ticket in tickets_data
            ]
            
            logger.info(f"Found {len(tickets)} tickets for phone {phone_number}")
            return tickets
            
        except Exception as e:
            logger.error(f"Failed to query tickets by phone: {e}")
            return []
    
    async def query_tickets_by_name(self, client_name: str) -> List[TicketInfo]:
        """
        Query tickets by client name
        
        Args:
            client_name: Client name
            
        Returns:
            List of tickets associated with the client
        """
        try:
            response = await self._invoke_mcp_tool(
                tool_name='query_tickets_by_name',
                parameters={'client_name': client_name}
            )
            
            tickets_data = response.get('tickets', [])
            tickets = [
                HaloPSATicket(**ticket).to_ticket_info()
                for ticket in tickets_data
            ]
            
            logger.info(f"Found {len(tickets)} tickets for client {client_name}")
            return tickets
            
        except Exception as e:
            logger.error(f"Failed to query tickets by name: {e}")
            return []
    
    async def get_ticket_by_id(self, ticket_id: str) -> Optional[TicketInfo]:
        """
        Get ticket details by ticket ID
        
        Args:
            ticket_id: Ticket identifier
            
        Returns:
            Ticket information or None if not found
        """
        try:
            response = await self._invoke_mcp_tool(
                tool_name='get_ticket_details',
                parameters={'ticket_id': ticket_id}
            )
            
            ticket_data = response.get('ticket')
            if not ticket_data:
                logger.warning(f"Ticket {ticket_id} not found")
                return None
            
            ticket = HaloPSATicket(**ticket_data).to_ticket_info()
            
            # Get pending orders if available
            orders_data = response.get('pending_orders', [])
            if orders_data:
                ticket.pending_orders = [
                    OrderInfo(**order) for order in orders_data
                ]
            
            logger.info(f"Retrieved ticket {ticket_id}")
            return ticket
            
        except Exception as e:
            logger.error(f"Failed to get ticket details: {e}")
            return None
    
    async def search_tickets(self, keywords: List[str]) -> List[TicketInfo]:
        """
        Search tickets by keywords
        
        Args:
            keywords: List of keywords to search for
            
        Returns:
            List of matching tickets
        """
        try:
            response = await self._invoke_mcp_tool(
                tool_name='search_tickets',
                parameters={'keywords': keywords}
            )
            
            tickets_data = response.get('tickets', [])
            tickets = [
                HaloPSATicket(**ticket).to_ticket_info()
                for ticket in tickets_data
            ]
            
            logger.info(f"Found {len(tickets)} tickets matching keywords: {keywords}")
            return tickets
            
        except Exception as e:
            logger.error(f"Failed to search tickets: {e}")
            return []
