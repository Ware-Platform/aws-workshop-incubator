#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { ServiceDeskStack } from './stacks/service-desk-stack';
import { getEnvironmentConfig } from './config/environment';

const app = new cdk.App();

// Get environment from context (defaults to 'dev')
const environment = app.node.tryGetContext('environment') || 'dev';
const config = getEnvironmentConfig(environment);

// Create the main service desk stack
new ServiceDeskStack(app, `ServiceDeskStack-${config.environment}`, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1',
  },
  stackName: `agentcore-service-desk-${config.environment}`,
  description: `AgentCore Service Desk System - ${config.environment} environment`,
  tags: {
    Environment: config.environment,
    Project: 'AgentCore Service Desk',
    ManagedBy: 'CDK',
  },
  config,
});

app.synth();
