"""
Structured Logger for Python Agents
Provides consistent, structured logging for agent operations
"""

import json
import logging
import os
import time
from datetime import datetime
from enum import Enum
from typing import Any, Dict, Optional


class LogLevel(str, Enum):
    """Log levels"""
    DEBUG = "DEBUG"
    INFO = "INFO"
    WARN = "WARN"
    ERROR = "ERROR"


class StructuredLogger:
    """Structured logger for agents"""

    def __init__(self, context: Optional[Dict[str, Any]] = None, log_level: Optional[LogLevel] = None):
        """
        Initialize structured logger

        Args:
            context: Base context to include in all log entries
            log_level: Minimum log level to output
        """
        self.context = context or {}
        self.context.update({
            'function_name': os.environ.get('AWS_LAMBDA_FUNCTION_NAME', 'unknown'),
            'environment': os.environ.get('ENVIRONMENT', 'unknown'),
        })

        # Parse log level from environment or use provided
        env_log_level = os.environ.get('LOG_LEVEL', '').upper()
        if env_log_level in [level.value for level in LogLevel]:
            self.log_level = LogLevel(env_log_level)
        elif log_level:
            self.log_level = log_level
        else:
            self.log_level = LogLevel.INFO

        # Configure Python logging to output JSON
        logging.basicConfig(
            level=getattr(logging, self.log_level.value),
            format='%(message)s'
        )
        self.logger = logging.getLogger(__name__)

    def _should_log(self, level: LogLevel) -> bool:
        """Check if log level should be logged"""
        levels = [LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR]
        current_level_index = levels.index(self.log_level)
        message_level_index = levels.index(level)
        return message_level_index >= current_level_index

    def _create_log_entry(
        self,
        level: LogLevel,
        message: str,
        additional_context: Optional[Dict[str, Any]] = None,
        error: Optional[Exception] = None,
        metrics: Optional[Dict[str, float]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Create structured log entry"""
        entry = {
            'timestamp': datetime.utcnow().isoformat() + 'Z',
            'level': level.value,
            'message': message,
            'context': {
                **self.context,
                **(additional_context or {})
            }
        }

        if error:
            entry['error'] = {
                'name': type(error).__name__,
                'message': str(error),
                'type': type(error).__module__ + '.' + type(error).__name__
            }

        if metrics:
            entry['metrics'] = metrics

        if metadata:
            entry['metadata'] = metadata

        return entry

    def _write(self, entry: Dict[str, Any]) -> None:
        """Write log entry to stdout"""
        if self._should_log(LogLevel(entry['level'])):
            print(json.dumps(entry))

    def debug(
        self,
        message: str,
        context: Optional[Dict[str, Any]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> None:
        """Log debug message"""
        self._write(self._create_log_entry(LogLevel.DEBUG, message, context, metadata=metadata))

    def info(
        self,
        message: str,
        context: Optional[Dict[str, Any]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> None:
        """Log info message"""
        self._write(self._create_log_entry(LogLevel.INFO, message, context, metadata=metadata))

    def warn(
        self,
        message: str,
        context: Optional[Dict[str, Any]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> None:
        """Log warning message"""
        self._write(self._create_log_entry(LogLevel.WARN, message, context, metadata=metadata))

    def error(
        self,
        message: str,
        error: Optional[Exception] = None,
        context: Optional[Dict[str, Any]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> None:
        """Log error message"""
        self._write(self._create_log_entry(LogLevel.ERROR, message, context, error, metadata=metadata))

    def metric(
        self,
        message: str,
        metrics: Dict[str, float],
        context: Optional[Dict[str, Any]] = None
    ) -> None:
        """Log with metrics"""
        self._write(self._create_log_entry(LogLevel.INFO, message, context, metrics=metrics))

    def child(self, additional_context: Dict[str, Any]) -> 'StructuredLogger':
        """Create child logger with additional context"""
        return StructuredLogger(
            context={**self.context, **additional_context},
            log_level=self.log_level
        )

    def update_context(self, additional_context: Dict[str, Any]) -> None:
        """Update logger context"""
        self.context.update(additional_context)

    def log_invocation_start(self, event: Dict[str, Any]) -> None:
        """Log Lambda invocation start"""
        self.info(
            'Lambda invocation started',
            metadata={
                'event_type': event.get('requestContext', {}).get('eventType', 'unknown'),
                'event_source': event.get('source', 'unknown')
            }
        )

    def log_invocation_end(self, duration: float, success: bool) -> None:
        """Log Lambda invocation end"""
        self.metric(
            'Lambda invocation completed',
            metrics={
                'duration': duration,
                'success': 1.0 if success else 0.0
            }
        )

    def log_agent_invocation(
        self,
        agent_name: str,
        action: str,
        duration: float,
        success: bool,
        error: Optional[Exception] = None
    ) -> None:
        """Log agent invocation"""
        self.metric(
            f'Agent invocation: {agent_name}.{action}',
            metrics={
                'duration': duration,
                'success': 1.0 if success else 0.0
            },
            context={
                'agent_name': agent_name,
                'action': action
            }
        )

        if error:
            self.error(
                f'Agent invocation failed: {agent_name}.{action}',
                error=error,
                context={'agent_name': agent_name, 'action': action}
            )

    def log_mcp_server_call(
        self,
        server_name: str,
        operation: str,
        duration: float,
        success: bool,
        error: Optional[Exception] = None
    ) -> None:
        """Log MCP server call"""
        self.metric(
            f'MCP server call: {server_name}.{operation}',
            metrics={
                'duration': duration,
                'success': 1.0 if success else 0.0
            },
            context={
                'mcp_server': server_name,
                'operation': operation
            }
        )

        if error:
            self.error(
                f'MCP server call failed: {server_name}.{operation}',
                error=error,
                context={'mcp_server': server_name, 'operation': operation}
            )

    def log_intent_analysis(
        self,
        session_id: str,
        transcription_text: str,
        intent: str,
        confidence: float,
        duration: float
    ) -> None:
        """Log intent analysis"""
        self.metric(
            'Intent analysis completed',
            metrics={
                'duration': duration,
                'confidence': confidence,
                'text_length': len(transcription_text)
            },
            context={
                'session_id': session_id,
                'intent': intent
            }
        )

    def log_sub_agent_delegation(
        self,
        session_id: str,
        sub_agent_name: str,
        reason: str,
        duration: float,
        success: bool
    ) -> None:
        """Log sub-agent delegation"""
        self.metric(
            f'Sub-agent delegation: {sub_agent_name}',
            metrics={
                'duration': duration,
                'success': 1.0 if success else 0.0
            },
            context={
                'session_id': session_id,
                'sub_agent': sub_agent_name,
                'reason': reason
            }
        )


def create_logger(context: Optional[Dict[str, Any]] = None, log_level: Optional[LogLevel] = None) -> StructuredLogger:
    """Create a logger instance"""
    return StructuredLogger(context, log_level)


def log_execution(func):
    """Decorator for logging function execution"""
    def wrapper(*args, **kwargs):
        logger = create_logger({'function_name': func.__name__})
        start_time = time.time()

        try:
            logger.info(f'Executing {func.__name__}')
            result = func(*args, **kwargs)
            duration = (time.time() - start_time) * 1000  # Convert to ms
            logger.log_invocation_end(duration, True)
            return result
        except Exception as error:
            duration = (time.time() - start_time) * 1000
            logger.log_invocation_end(duration, False)
            logger.error(f'Error executing {func.__name__}', error=error)
            raise

    return wrapper
