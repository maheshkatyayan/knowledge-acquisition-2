---
type: API Concept
title: "Amazon Ads API"
description: "The programmatic interface to Amazon advertising, its endpoint regions, and its operational constraints."
tags: [api, integration, regions]
timestamp: "2026-08-11T00:00:00Z"
id: amazon-ads-api
confidence: high
aliases: ["Ads API", "Advertising API"]
sources:
  - key: S2
    url: "https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md"
    type: repo
    is_official: false
    last_checked: "2026-08-11"
  - key: S4
    url: "https://pypi.org/pypi/amazon-ads-mcp/json"
    type: mcp-listing
    is_official: false
    last_checked: "2026-08-11"
  - key: S6
    url: "https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-11"
related: [amazon-ads-mcp-servers, api-authentication, campaign-reporting, marketplace-availability, postman-collections]
---

## Overview
The Amazon Ads API is grouped into three endpoint regions rather than per marketplace, so the 22 Sponsored Products marketplaces map onto NA, EU, and FE. Rate limiting is the caller's responsibility.

## Facts
- The Amazon Ads API exposes endpoints in three regions: NA, EU, and FE. [source: S2+S4, confidence: high]
- NA covers North America (amazon.com), EU covers Europe (amazon.co.uk, amazon.de and others), and FE covers the Far East (amazon.co.jp and others). [source: S2, confidence: high]
- The Amazon Ads API enforces rate limits, and a client that does not implement rate-limit handling will hit them. [source: S2, confidence: high]
- Amazon offers a sandbox mode that clients can target instead of production. [source: S2, confidence: medium]
- Amazon Ads API v1 is a rebuilt API surface providing a common model across advertising products, intended to improve compatibility with client library generators. [source: S4, confidence: medium]
- Amazon Ads API v1 endpoints were in beta at the time of the source's publication, with features and endpoints subject to change. [source: S4, confidence: high]
- API coverage spans campaigns, profiles, reporting, DSP, and AMC workflows. [source: S4, confidence: medium]
- The Unified API interface uses the specific path `/adsApi/v1` for unified access to advertising resources. [source: S6, confidence: high]
- The Unified API is organized by resource type rather than by ad product, grouping functionality logically rather than by marketing category. [source: S6, confidence: high]
- Unified API resources are divided into production resources and beta resources, with beta resources explicitly marked as unstable and subject to change. [source: S6, confidence: high]
- Production Unified API resources include budgets, campaigns, product ads, keywords, negative keywords, product targeting, negative targeting, and bid recommendations. [source: S6, confidence: high]
- Beta Unified API resources include ad groups, bids, and keyword recommendations, with explicit warnings that these are subject to change without notice. [source: S6, confidence: high]
- Postman collections use region-specific endpoint variables: `api_url_na` for North America, `api_url_eu` for Europe, and `api_url_fe` for Far East. [source: S6, confidence: high]
- The Amazon Ads API supports Sponsored Products v3, Sponsored Brands v4, and reporting API v3 and v2 endpoints simultaneously. [source: S6, confidence: high]
- The API also provides access to DSP, Amazon Marketing Stream, and Amazon Marketing Cloud resources through unified endpoints. [source: S6, confidence: high]

## Related concepts
- [Amazon Ads Mcp Servers](amazon-ads-mcp-servers.md)
- [Api Authentication](api-authentication.md)
- [Campaign Reporting](campaign-reporting.md)
- [Marketplace Availability](marketplace-availability.md)
- [Postman Collections](postman-collections.md)

## Citations
[1] [cprice70/amazonads-mcp README](https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md) - S2, repo, checked 2026-08-11
[2] [amazon-ads-mcp on PyPI](https://pypi.org/pypi/amazon-ads-mcp/json) - S4, mcp-listing, checked 2026-08-11
[3] [Amazon Ads Postman Collections README](https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md) - S6, repo, checked 2026-08-11

## Changelog
- 2026-08-11: updated with Unified API specifics and API version support details from S6
- 2026-08-11: created from S2 and S4
