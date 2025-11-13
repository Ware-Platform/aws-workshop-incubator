import type { CallSession, TranscriptionEvent, InsightData, TicketInfo, KnowledgeArticle } from '@agentcore-service-desk/shared-types';
import { jsPDF } from 'jspdf';

export function exportToText(session: CallSession): void {
  const lines: string[] = [];
  
  lines.push('='.repeat(60));
  lines.push('CALL SUMMARY');
  lines.push('='.repeat(60));
  lines.push('');
  lines.push(`Session ID: ${session.sessionId}`);
  lines.push(`Client Phone: ${session.clientPhoneNumber}`);
  lines.push(`Operator: ${session.operatorId}`);
  lines.push(`Start Time: ${new Date(session.startTime).toLocaleString()}`);
  if (session.endTime) {
    lines.push(`End Time: ${new Date(session.endTime).toLocaleString()}`);
  }
  lines.push('');
  
  lines.push('-'.repeat(60));
  lines.push('TRANSCRIPTION');
  lines.push('-'.repeat(60));
  lines.push('');
  
  session.transcriptionEvents
    .filter(t => !t.isPartial)
    .forEach(t => {
      const time = new Date(t.timestamp).toLocaleTimeString();
      const speaker = t.speaker === 'CLIENT' ? 'Client' : 'Operator';
      lines.push(`[${time}] ${speaker}: ${t.text}`);
      lines.push('');
    });
  
  if (session.insights.length > 0) {
    lines.push('-'.repeat(60));
    lines.push('INSIGHTS');
    lines.push('-'.repeat(60));
    lines.push('');
    
    session.insights.forEach((insight, index) => {
      lines.push(`${index + 1}. ${insight.type.toUpperCase()}`);
      
      if (insight.type === 'ticket') {
        const ticket = insight.data as TicketInfo;
        lines.push(`   Ticket #${ticket.ticketId}`);
        lines.push(`   Status: ${ticket.status}`);
        lines.push(`   Priority: ${ticket.priority}`);
        lines.push(`   Issue: ${ticket.issueDescription}`);
        if (ticket.pendingOrders && ticket.pendingOrders.length > 0) {
          lines.push(`   Pending Orders: ${ticket.pendingOrders.length}`);
        }
      } else if (insight.type === 'knowledge') {
        const article = insight.data as KnowledgeArticle;
        lines.push(`   ${article.title}`);
        lines.push(`   Category: ${article.category}`);
        lines.push(`   URL: ${article.url}`);
      }
      
      lines.push('');
    });
  }
  
  const content = lines.join('\n');
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `call-summary-${session.sessionId}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToPDF(session: CallSession): void {
  const doc = new jsPDF();
  let yPos = 20;
  const lineHeight = 7;
  const pageHeight = doc.internal.pageSize.height;
  const margin = 20;
  
  const addText = (text: string, fontSize: number = 10, isBold: boolean = false) => {
    if (yPos > pageHeight - margin) {
      doc.addPage();
      yPos = margin;
    }
    doc.setFontSize(fontSize);
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.text(text, margin, yPos);
    yPos += lineHeight;
  };
  
  const addWrappedText = (text: string, maxWidth: number = 170) => {
    if (yPos > pageHeight - margin) {
      doc.addPage();
      yPos = margin;
    }
    const lines = doc.splitTextToSize(text, maxWidth);
    lines.forEach((line: string) => {
      if (yPos > pageHeight - margin) {
        doc.addPage();
        yPos = margin;
      }
      doc.text(line, margin, yPos);
      yPos += lineHeight;
    });
  };
  
  // Header
  addText('CALL SUMMARY', 16, true);
  yPos += 5;
  
  // Session info
  addText(`Session ID: ${session.sessionId}`, 10, true);
  addText(`Client Phone: ${session.clientPhoneNumber}`);
  addText(`Operator: ${session.operatorId}`);
  addText(`Start Time: ${new Date(session.startTime).toLocaleString()}`);
  if (session.endTime) {
    addText(`End Time: ${new Date(session.endTime).toLocaleString()}`);
  }
  yPos += 5;
  
  // Transcription
  addText('TRANSCRIPTION', 14, true);
  yPos += 2;
  
  session.transcriptionEvents
    .filter(t => !t.isPartial)
    .forEach(t => {
      const time = new Date(t.timestamp).toLocaleTimeString();
      const speaker = t.speaker === 'CLIENT' ? 'Client' : 'Operator';
      addText(`[${time}] ${speaker}:`, 10, true);
      addWrappedText(t.text);
      yPos += 2;
    });
  
  // Insights
  if (session.insights.length > 0) {
    yPos += 5;
    addText('INSIGHTS', 14, true);
    yPos += 2;
    
    session.insights.forEach((insight, index) => {
      addText(`${index + 1}. ${insight.type.toUpperCase()}`, 10, true);
      
      if (insight.type === 'ticket') {
        const ticket = insight.data as TicketInfo;
        addText(`Ticket #${ticket.ticketId} - ${ticket.status}`);
        addText(`Priority: ${ticket.priority}`);
        addWrappedText(`Issue: ${ticket.issueDescription}`);
      } else if (insight.type === 'knowledge') {
        const article = insight.data as KnowledgeArticle;
        addWrappedText(article.title);
        addText(`Category: ${article.category}`);
        addText(`URL: ${article.url}`, 8);
      }
      
      yPos += 3;
    });
  }
  
  doc.save(`call-summary-${session.sessionId}.pdf`);
}
