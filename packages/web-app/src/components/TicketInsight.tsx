'use client';

import type { TicketInfo } from '@agentcore-service-desk/shared-types';
import { Ticket, Clock, User, AlertCircle, Package } from 'lucide-react';

interface TicketInsightProps {
  ticket: TicketInfo;
}

export function TicketInsight({ ticket }: TicketInsightProps) {
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'open':
        return 'bg-blue-100 text-blue-800';
      case 'in_progress':
        return 'bg-yellow-100 text-yellow-800';
      case 'pending':
        return 'bg-orange-100 text-orange-800';
      case 'resolved':
        return 'bg-green-100 text-green-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'critical':
        return 'text-red-600';
      case 'high':
        return 'text-orange-600';
      case 'medium':
        return 'text-yellow-600';
      case 'low':
        return 'text-green-600';
      default:
        return 'text-gray-600';
    }
  };

  return (
    <div className="bg-white border border-blue-200 rounded-lg p-4 space-y-3">
      <div className="flex items-start justify-between">
        <div className="flex items-center space-x-2">
          <Ticket className="w-5 h-5 text-blue-600" />
          <div>
            <div className="text-sm font-semibold text-gray-900">
              Ticket #{ticket.ticketId}
            </div>
            <div className="text-xs text-gray-500">{ticket.clientName}</div>
          </div>
        </div>
        <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusColor(ticket.status)}`}>
          {ticket.status.replace('_', ' ')}
        </span>
      </div>

      <div className="text-sm text-gray-700">
        <p className="line-clamp-3">{ticket.issueDescription}</p>
      </div>

      <div className="flex items-center space-x-4 text-xs text-gray-500">
        <div className="flex items-center space-x-1">
          <AlertCircle className={`w-3 h-3 ${getPriorityColor(ticket.priority)}`} />
          <span className="capitalize">{ticket.priority}</span>
        </div>
        {ticket.assignedTo && (
          <div className="flex items-center space-x-1">
            <User className="w-3 h-3" />
            <span>{ticket.assignedTo}</span>
          </div>
        )}
        <div className="flex items-center space-x-1">
          <Clock className="w-3 h-3" />
          <span>{new Date(ticket.updatedAt).toLocaleDateString()}</span>
        </div>
      </div>

      {ticket.pendingOrders && ticket.pendingOrders.length > 0 && (
        <div className="pt-3 border-t border-gray-200">
          <div className="flex items-center space-x-1 text-xs font-medium text-gray-700 mb-2">
            <Package className="w-3 h-3" />
            <span>Pending Orders</span>
          </div>
          <div className="space-y-2">
            {ticket.pendingOrders.map((order) => (
              <div key={order.orderId} className="text-xs bg-gray-50 rounded p-2">
                <div className="font-medium text-gray-900">{order.description}</div>
                <div className="flex items-center justify-between mt-1 text-gray-500">
                  <span>{order.status}</span>
                  {order.estimatedDelivery && (
                    <span>ETA: {new Date(order.estimatedDelivery).toLocaleDateString()}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
