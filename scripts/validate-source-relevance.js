/**
 * Source Relevance Validation
 *
 * Pre-processing validation to check if sources are relevant to Amazon Ads
 * before processing through the full pipeline. This prevents wasting processing
 * time on irrelevant content.
 */

/**
 * Keywords and patterns that indicate Amazon Ads relevance
 */
const AMAZON_ADS_KEYWORDS = [
  // Amazon Ads specific terms
  'amazon ads', 'amazon advertising', 'amazon广告',
  'sponsored products', 'sponsored brands', 'sponsored display',
  'amazon dsp', 'demand-side platform',

  // API related
  'amazon ads api', 'advertising api',

  // Amazon Ads specific features
  'campaign reporting', 'keyword targeting', 'product targeting',
  'bid strategy', 'cpc bidding', 'budget management',

  // Amazon Ads integrations
  'amazon ads mcp', 'model context protocol',
  'amazon ads events', 'conversion tracking',

  // Related Amazon services
  'amazon marketplace', 'amazon product ads',
];

/**
 * Keywords and patterns that indicate non-Amazon Ads content
 */
const EXCLUDED_KEYWORDS = [
  // AWS services (not Amazon Ads)
  'amazon s3', 'amazon ec2', 'aws s3', 'amazon simple storage',
  'amazon glacier', 'amazon rds', 'amazon lambda',

  // Other Amazon services unrelated to advertising
  'amazon kindle', 'amazon prime video', 'amazon music',
  'amazon alexa', 'amazon echo',

  // General storage/computing (not advertising)
  'data storage', 'cloud storage', 'object storage',
  'compute services', 'database services',
];

/**
 * Check if content contains Amazon Ads related keywords
 */
function hasAmazonAdsContent(content) {
  const lowerContent = content.toLowerCase();
  return AMAZON_ADS_KEYWORDS.some(keyword =>
    lowerContent.includes(keyword.toLowerCase())
  );
}

/**
 * Check if content contains excluded keywords
 */
function hasExcludedContent(content) {
  const lowerContent = content.toLowerCase();
  return EXCLUDED_KEYWORDS.some(keyword =>
    lowerContent.includes(keyword.toLowerCase())
  );
}

/**
 * Validate if a source is relevant to Amazon Ads
 */
export function validateSourceRelevance(content, url = '') {
  const contentLower = content.toLowerCase();
  const urlLower = url.toLowerCase();

  // Check for excluded content first
  if (hasExcludedContent(content)) {
    return {
      isRelevant: false,
      reason: 'Content contains excluded keywords (likely non-ads AWS services)',
      confidence: 'high'
    };
  }

  // Check URL for relevance indicators
  const urlIndicators = [
    'amazon-ads', 'advertising.amazon', 'amzn/ads',
    'sponsored-products', 'sponsored-brands'
  ];

  const hasRelevantUrl = urlIndicators.some(indicator => urlLower.includes(indicator));
  const hasRelevantContent = hasAmazonAdsContent(content);

  if (hasRelevantUrl && hasRelevantContent) {
    return {
      isRelevant: true,
      reason: 'Both URL and content indicate Amazon Ads relevance',
      confidence: 'high'
    };
  }

  if (hasRelevantContent) {
    return {
      isRelevant: true,
      reason: 'Content contains Amazon Ads related keywords',
      confidence: 'medium'
    };
  }

  if (hasRelevantUrl) {
    return {
      isRelevant: true,
      reason: 'URL indicates Amazon Ads relevance',
      confidence: 'medium'
    };
  }

  return {
    isRelevant: false,
    reason: 'No clear Amazon Ads relevance indicators found',
    confidence: 'medium'
  };
}

/**
 * Validate multiple sources and return summary
 */
export function validateMultipleSources(sources) {
  const results = [];
  let relevantCount = 0;
  let excludedCount = 0;
  let uncertainCount = 0;

  for (const { content, url } of sources) {
    const result = validateSourceRelevance(content, url);
    results.push({ url, ...result });

    if (result.isRelevant) {
      relevantCount++;
    } else if (result.confidence === 'high') {
      excludedCount++;
    } else {
      uncertainCount++;
    }
  }

  return {
    results,
    summary: {
      total: sources.length,
      relevant: relevantCount,
      excluded: excludedCount,
      uncertain: uncertainCount
    }
  };
}

// CLI interface
if (process.argv[1] && import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`) {
  const content = process.argv[2];
  const url = process.argv[3] || '';

  if (!content) {
    console.error('Usage: node scripts/validate-source-relevance.js "<content>" "<url>"');
    process.exit(1);
  }

  const result = validateSourceRelevance(content, url);
  console.log(JSON.stringify(result, null, 2));

  // Exit with appropriate code
  process.exit(result.isRelevant ? 0 : 1);
}

export default {
  validateSourceRelevance,
  validateMultipleSources,
  AMAZON_ADS_KEYWORDS,
  EXCLUDED_KEYWORDS
};