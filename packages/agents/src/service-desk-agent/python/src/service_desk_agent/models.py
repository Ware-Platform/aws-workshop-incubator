"""
Data models for Service Desk Agent
"""

from typing import Optional, Literal, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field


class OrderInfo(BaseModel):
    """Information about a pending order"""
    
    order_id: str = Field(description="Unique order identifier")
    description: str = Field(description="Order description")
    status: str = Field(description="Order status")
    estimated_delivery: Optional[str] = Field(
        default=None,
        description="Estimated delivery date (ISO 8601)"
    )


class TicketInfo(BaseModel):
    """Ticket information from HaloPSA"""
    
    ticket_id: str = Field(description="Unique ticket identifier")
    client_name: str = Field(description="Client name")
    phone_number: str = Field(description="Client phone number")
    issue_description: str = Field(description="Description of the issue")
    status: Literal["open", "in_progress", "pending", "resolved"] = Field(
        description="Current ticket status"
    )
    priority: Literal["low", "medium", "high", "critical"] = Field(
        description="Ticket priority"
    )
    assigned_to: Optional[str] = Field(
        default=None,
        description="Technician assigned to the ticket"
    )
    pending_orders: List[OrderInfo] = Field(
        default_factory=list,
        description="List of pending orders associated with the ticket"
    )
    created_at: str = Field(description="Ticket creation timestamp (ISO 8601)")
    updated_at: str = Field(description="Last update timestamp (ISO 8601)")


class ServiceDeskAgentRequest(BaseModel):
    """Request to Service Desk Agent"""
    
    action: Literal[
        "query_by_phone",
        "query_by_name",
        "get_ticket_details",
        "search_tickets"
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


class ServiceDeskAgentResponse(BaseModel):
    """Response from Service Desk Agent"""
    
    request_id: str = Field(description="Unique request identifier")
    timestamp: str = Field(description="ISO 8601 timestamp")
    success: bool = Field(description="Whether the request succeeded")
    
    tickets: List[TicketInfo] = Field(
        default_factory=list,
        description="List of tickets returned"
    )
    
    error: Optional[Dict[str, str]] = Field(
        default=None,
        description="Error information if failed"
    )
    
    metadata: Dict[str, Any] = Field(
        default_factory=dict,
        description="Additional metadata (execution time, API calls, etc.)"
    )


class HaloPSATicket(BaseModel):
    """Raw ticket data from HaloPSA API"""
    
    id: str
    summary: str
    details: str
    status_id: int
    priority_id: int
    user_name: Optional[str] = None
    user_phone: Optional[str] = None
    agent_name: Optional[str] = None
    created_date: str
    modified_date: str
    
    def to_ticket_info(self) -> TicketInfo:
        """Convert HaloPSA ticket to TicketInfo model"""
        
        # Map status IDs to status strings
        status_map = {
            1: "open",
            2: "in_progress",
            3: "pending",
            4: "resolved"
        }
        
        # Map priority IDs to priority strings
        priority_map = {
            1: "low",
            2: "medium",
            3: "high",
            4: "critical"
        }
        
        return TicketInfo(
            ticket_id=self.id,
            client_name=self.user_name or "Unknown",
            phone_number=self.user_phone or "",
            issue_description=self.details or self.summary,
            status=status_map.get(self.status_id, "open"),
            priority=priority_map.get(self.priority_id, "medium"),
            assigned_to=self.agent_name,
            pending_orders=[],  # Will be populated separately if needed
            created_at=self.created_date,
            updated_at=self.modified_date
        )
