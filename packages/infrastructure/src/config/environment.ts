// Environment-specific configuration

export interface EnvironmentConfig {
  environment: 'dev' | 'staging' | 'prod';
  
  // Amazon Connect configuration
  connect: {
    instanceAlias: string;
  };
  
  // Transcribe configuration
  transcribe: {
    languageCode: string;
    enableSentimentAnalysis: boolean;
  };
  
  // AgentCore configuration
  agentCore: {
    memoryRetentionDays: number;
    observabilityEnabled: boolean;
  };
  
  // Lambda configuration
  lambda: {
    memorySize: number;
    timeout: number;
  };
  
  // WebSocket API configuration
  websocket: {
    throttleRateLimit: number;
    throttleBurstLimit: number;
  };
  
  // Monitoring configuration
  monitoring?: {
    alarmEmails?: string[];
    logRetentionDays?: number;
  };
}

const devConfig: EnvironmentConfig = {
  environment: 'dev',
  connect: {
    instanceAlias: 'service-desk-dev',
  },
  transcribe: {
    languageCode: 'en-US',
    enableSentimentAnalysis: true,
  },
  agentCore: {
    memoryRetentionDays: 30,
    observabilityEnabled: true,
  },
  lambda: {
    memorySize: 512,
    timeout: 30,
  },
  websocket: {
    throttleRateLimit: 100,
    throttleBurstLimit: 200,
  },
  monitoring: {
    alarmEmails: [],
    logRetentionDays: 90,
  },
};

const stagingConfig: EnvironmentConfig = {
  environment: 'staging',
  connect: {
    instanceAlias: 'service-desk-staging',
  },
  transcribe: {
    languageCode: 'en-US',
    enableSentimentAnalysis: true,
  },
  agentCore: {
    memoryRetentionDays: 60,
    observabilityEnabled: true,
  },
  lambda: {
    memorySize: 1024,
    timeout: 60,
  },
  websocket: {
    throttleRateLimit: 500,
    throttleBurstLimit: 1000,
  },
  monitoring: {
    alarmEmails: [],
    logRetentionDays: 90,
  },
};

const prodConfig: EnvironmentConfig = {
  environment: 'prod',
  connect: {
    instanceAlias: 'service-desk-prod',
  },
  transcribe: {
    languageCode: 'en-US',
    enableSentimentAnalysis: true,
  },
  agentCore: {
    memoryRetentionDays: 90,
    observabilityEnabled: true,
  },
  lambda: {
    memorySize: 2048,
    timeout: 60,
  },
  websocket: {
    throttleRateLimit: 1000,
    throttleBurstLimit: 2000,
  },
  monitoring: {
    alarmEmails: [],
    logRetentionDays: 90,
  },
};

export function getEnvironmentConfig(environment: string): EnvironmentConfig {
  switch (environment) {
    case 'dev':
      return devConfig;
    case 'staging':
      return stagingConfig;
    case 'prod':
      return prodConfig;
    default:
      console.warn(`Unknown environment: ${environment}, defaulting to dev`);
      return devConfig;
  }
}
