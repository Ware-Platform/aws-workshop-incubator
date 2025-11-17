/**
 * Structured Logger for Lambda Functions
 * Provides consistent, structured logging across all Lambda functions
 * with support for CloudWatch Logs Insights queries
 */

export enum LogLevel {
  DEBUG = 'DEBUG',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
}

export interface LogContext {
  sessionId?: string;
  connectionId?: string;
  requestId?: string;
  operatorId?: string;
  clientPhoneNumber?: string;
  agentName?: string;
  functionName?: string;
  [key: string]: any;
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: LogContext;
  error?: {
    name: string;
    message: string;
    stack?: string;
    code?: string;
  };
  metrics?: {
    [key: string]: number;
  };
  metadata?: {
    [key: string]: any;
  };
}

export class StructuredLogger {
  private context: LogContext;
  private logLevel: LogLevel;

  constructor(context: LogContext = {}, logLevel: LogLevel = LogLevel.INFO) {
    this.context = {
      ...context,
      functionName: process.env.AWS_LAMBDA_FUNCTION_NAME,
      environment: process.env.ENVIRONMENT || 'unknown',
    };
    this.logLevel = this.parseLogLevel(process.env.LOG_LEVEL) || logLevel;
  }

  /**
   * Parse log level from string
   */
  private parseLogLevel(level?: string): LogLevel | undefined {
    if (!level) return undefined;
    const upperLevel = level.toUpperCase();
    return Object.values(LogLevel).includes(upperLevel as LogLevel)
      ? (upperLevel as LogLevel)
      : undefined;
  }

  /**
   * Check if log level should be logged
   */
  private shouldLog(level: LogLevel): boolean {
    const levels = [LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR];
    const currentLevelIndex = levels.indexOf(this.logLevel);
    const messageLevelIndex = levels.indexOf(level);
    return messageLevelIndex >= currentLevelIndex;
  }

  /**
   * Create log entry
   */
  private createLogEntry(
    level: LogLevel,
    message: string,
    additionalContext?: Partial<LogContext>,
    error?: Error,
    metrics?: { [key: string]: number },
    metadata?: { [key: string]: any }
  ): LogEntry {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      context: {
        ...this.context,
        ...additionalContext,
      },
    };

    if (error) {
      entry.error = {
        name: error.name,
        message: error.message,
        stack: error.stack,
        code: (error as any).code,
      };
    }

    if (metrics) {
      entry.metrics = metrics;
    }

    if (metadata) {
      entry.metadata = metadata;
    }

    return entry;
  }

  /**
   * Write log entry to stdout
   */
  private write(entry: LogEntry): void {
    if (this.shouldLog(entry.level)) {
      console.log(JSON.stringify(entry));
    }
  }

  /**
   * Log debug message
   */
  public debug(
    message: string,
    context?: Partial<LogContext>,
    metadata?: { [key: string]: any }
  ): void {
    this.write(this.createLogEntry(LogLevel.DEBUG, message, context, undefined, undefined, metadata));
  }

  /**
   * Log info message
   */
  public info(
    message: string,
    context?: Partial<LogContext>,
    metadata?: { [key: string]: any }
  ): void {
    this.write(this.createLogEntry(LogLevel.INFO, message, context, undefined, undefined, metadata));
  }

  /**
   * Log warning message
   */
  public warn(
    message: string,
    context?: Partial<LogContext>,
    metadata?: { [key: string]: any }
  ): void {
    this.write(this.createLogEntry(LogLevel.WARN, message, context, undefined, undefined, metadata));
  }

  /**
   * Log error message
   */
  public error(
    message: string,
    error?: Error,
    context?: Partial<LogContext>,
    metadata?: { [key: string]: any }
  ): void {
    this.write(this.createLogEntry(LogLevel.ERROR, message, context, error, undefined, metadata));
  }

  /**
   * Log with metrics
   */
  public metric(
    message: string,
    metrics: { [key: string]: number },
    context?: Partial<LogContext>
  ): void {
    this.write(this.createLogEntry(LogLevel.INFO, message, context, undefined, metrics));
  }

  /**
   * Create child logger with additional context
   */
  public child(additionalContext: Partial<LogContext>): StructuredLogger {
    return new StructuredLogger(
      {
        ...this.context,
        ...additionalContext,
      },
      this.logLevel
    );
  }

  /**
   * Update context
   */
  public updateContext(additionalContext: Partial<LogContext>): void {
    this.context = {
      ...this.context,
      ...additionalContext,
    };
  }

  /**
   * Log Lambda invocation start
   */
  public logInvocationStart(event: any): void {
    this.info('Lambda invocation started', undefined, {
      eventType: event.requestContext?.eventType || event.Records?.[0]?.eventSource || 'unknown',
      eventSource: event.source || event.Records?.[0]?.eventSource,
    });
  }

  /**
   * Log Lambda invocation end
   */
  public logInvocationEnd(duration: number, success: boolean): void {
    this.metric('Lambda invocation completed', {
      duration,
      success: success ? 1 : 0,
    });
  }

  /**
   * Log API call
   */
  public logApiCall(
    service: string,
    operation: string,
    duration: number,
    success: boolean,
    error?: Error
  ): void {
    this.metric(
      `API call: ${service}.${operation}`,
      {
        duration,
        success: success ? 1 : 0,
      },
      {
        service,
        operation,
      }
    );

    if (error) {
      this.error(`API call failed: ${service}.${operation}`, error);
    }
  }

  /**
   * Log database operation
   */
  public logDatabaseOperation(
    operation: string,
    table: string,
    duration: number,
    success: boolean,
    itemCount?: number
  ): void {
    this.metric(
      `Database operation: ${operation} on ${table}`,
      {
        duration,
        success: success ? 1 : 0,
        ...(itemCount !== undefined && { itemCount }),
      },
      {
        operation,
        table,
      }
    );
  }

  /**
   * Log agent invocation
   */
  public logAgentInvocation(
    agentName: string,
    action: string,
    duration: number,
    success: boolean,
    error?: Error
  ): void {
    this.metric(
      `Agent invocation: ${agentName}.${action}`,
      {
        duration,
        success: success ? 1 : 0,
      },
      {
        agentName,
        action,
      }
    );

    if (error) {
      this.error(`Agent invocation failed: ${agentName}.${action}`, error, { agentName, action });
    }
  }

  /**
   * Log MCP server call
   */
  public logMcpServerCall(
    serverName: string,
    operation: string,
    duration: number,
    success: boolean,
    error?: Error
  ): void {
    this.metric(
      `MCP server call: ${serverName}.${operation}`,
      {
        duration,
        success: success ? 1 : 0,
      },
      {
        mcpServer: serverName,
        operation,
      }
    );

    if (error) {
      this.error(`MCP server call failed: ${serverName}.${operation}`, error, {
        mcpServer: serverName,
        operation,
      });
    }
  }

  /**
   * Log transcription event
   */
  public logTranscriptionEvent(
    sessionId: string,
    speaker: string,
    textLength: number,
    latency: number
  ): void {
    this.metric(
      'Transcription event processed',
      {
        textLength,
        latency,
      },
      {
        sessionId,
        speaker,
      }
    );
  }

  /**
   * Log WebSocket message
   */
  public logWebSocketMessage(
    connectionId: string,
    messageType: string,
    direction: 'inbound' | 'outbound',
    success: boolean
  ): void {
    this.info(`WebSocket message ${direction}: ${messageType}`, {
      connectionId,
      messageType,
      direction,
    });

    if (!success) {
      this.warn(`WebSocket message failed: ${messageType}`, {
        connectionId,
        messageType,
        direction,
      });
    }
  }
}

/**
 * Create a logger instance
 */
export function createLogger(context?: LogContext, logLevel?: LogLevel): StructuredLogger {
  return new StructuredLogger(context, logLevel);
}

/**
 * Decorator for logging function execution
 */
export function logExecution(target: any, propertyKey: string, descriptor: PropertyDescriptor) {
  const originalMethod = descriptor.value;

  descriptor.value = async function (...args: any[]) {
    const logger = createLogger({ functionName: propertyKey });
    const startTime = Date.now();

    try {
      logger.info(`Executing ${propertyKey}`);
      const result = await originalMethod.apply(this, args);
      const duration = Date.now() - startTime;
      logger.logInvocationEnd(duration, true);
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      logger.logInvocationEnd(duration, false);
      logger.error(`Error executing ${propertyKey}`, error as Error);
      throw error;
    }
  };

  return descriptor;
}
