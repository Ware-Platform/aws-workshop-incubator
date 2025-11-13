import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager';
import { Construct } from 'constructs';

export interface WebAppConstructProps {
  /**
   * WebSocket API Gateway URL for the backend
   */
  websocketUrl: string;

  /**
   * Optional custom domain name for the web app
   */
  domainName?: string;

  /**
   * Optional ACM certificate ARN for custom domain
   */
  certificateArn?: string;

  /**
   * Path to the built Next.js application
   */
  buildPath: string;
}

/**
 * Construct for deploying the Web App to AWS using S3 + CloudFront
 * 
 * This construct creates:
 * - S3 bucket for hosting static assets
 * - CloudFront distribution for CDN and HTTPS
 * - Optional custom domain configuration
 */
export class WebAppConstruct extends Construct {
  public readonly bucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;
  public readonly url: string;

  constructor(scope: Construct, id: string, props: WebAppConstructProps) {
    super(scope, id);

    // Create S3 bucket for hosting
    this.bucket = new s3.Bucket(this, 'WebAppBucket', {
      bucketName: `agentcore-service-desk-web-${cdk.Stack.of(this).account}`,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
    });

    // Create Origin Access Identity for CloudFront
    const originAccessIdentity = new cloudfront.OriginAccessIdentity(
      this,
      'WebAppOAI',
      {
        comment: 'OAI for AgentCore Service Desk Web App',
      }
    );

    // Grant CloudFront read access to S3 bucket
    this.bucket.grantRead(originAccessIdentity);

    // CloudFront distribution configuration
    const distributionProps: cloudfront.DistributionProps = {
      defaultBehavior: {
        origin: new origins.S3Origin(this.bucket, {
          originAccessIdentity,
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD_OPTIONS,
        compress: true,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      defaultRootObject: 'index.html',
      errorResponses: [
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.minutes(5),
        },
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.minutes(5),
        },
      ],
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      enableLogging: true,
      logBucket: new s3.Bucket(this, 'WebAppLogBucket', {
        removalPolicy: cdk.RemovalPolicy.DESTROY,
        autoDeleteObjects: true,
        encryption: s3.BucketEncryption.S3_MANAGED,
      }),
    };

    // Add custom domain if provided
    if (props.domainName && props.certificateArn) {
      const certificate = certificatemanager.Certificate.fromCertificateArn(
        this,
        'Certificate',
        props.certificateArn
      );

      distributionProps.domainNames = [props.domainName];
      distributionProps.certificate = certificate;
    }

    // Create CloudFront distribution
    this.distribution = new cloudfront.Distribution(
      this,
      'WebAppDistribution',
      distributionProps
    );

    // Deploy built Next.js app to S3
    new s3deploy.BucketDeployment(this, 'WebAppDeployment', {
      sources: [s3deploy.Source.asset(props.buildPath)],
      destinationBucket: this.bucket,
      distribution: this.distribution,
      distributionPaths: ['/*'],
      prune: true,
    });

    // Set the URL
    this.url = props.domainName
      ? `https://${props.domainName}`
      : `https://${this.distribution.distributionDomainName}`;

    // Outputs
    new cdk.CfnOutput(this, 'WebAppURL', {
      value: this.url,
      description: 'Web App URL',
    });

    new cdk.CfnOutput(this, 'CloudFrontDistributionId', {
      value: this.distribution.distributionId,
      description: 'CloudFront Distribution ID',
    });

    new cdk.CfnOutput(this, 'S3BucketName', {
      value: this.bucket.bucketName,
      description: 'S3 Bucket Name',
    });
  }
}
