---
type: Developer Tool
title: "Amazon Ads Postman Collections"
description: "Official Postman collections for testing and integrating with the Amazon Ads API, including both legacy and unified collection options."
tags: [postman, testing, api-integration]
timestamp: "2026-08-11T00:00:00Z"
id: postman-collections
confidence: high
aliases: ["Postman API Collections", "API Test Collections"]
sources:
  - key: S6
    url: "https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-11"
related: [amazon-ads-api, api-authentication]
---

## Overview
Amazon Ads provides official Postman collections to test and integrate with the Amazon Ads API, offering both a legacy collection for existing users and a unified collection that aligns with the newer API structure.

## Facts
- Amazon Ads provides two Postman collection options: a legacy collection and a unified collection. [source: S6, confidence: high]
- The legacy collection is designed for users familiar with the previous API structure, while the unified collection aligns with the new Unified API resource organization. [source: S6, confidence: high]
- Postman collections include predefined requests for all major API operations, including authentication, campaign management, reporting, and targeting. [source: S6, confidence: high]
- The unified collection uses the resource-based organization model, grouping endpoints by logical resource type rather than by ad product category. [source: S6, confidence: high]
- Postman collections support variable management for region-specific endpoints, allowing users to switch between NA, EU, and FE regions by changing the `current_url` variable. [source: S6, confidence: high]
- Regional endpoint variables are named `api_url_na` for North America, `api_url_eu` for Europe, and `api_url_fe` for Far East. [source: S6, confidence: high]
- The collections require secret variables including `client_secret`, `access_token`, and `refresh_token` that must be manually configured and stored securely. [source: S6, confidence: high]
- OAuth token management is handled through an Auth folder within the collections, providing reusable authentication flows. [source: S6, confidence: high]
- The legacy collection uses the `Amazon-Advertising-API-Scope` header with `{{profileId}}` for account context, while the unified collection uses `Amazon-Ads-AccountId` with `{{accountId}}`. [source: S6, confidence: high]
- Both collections support testing against Amazon's sandbox environment by switching the base URL to sandbox endpoints. [source: S6, confidence: high]
- The unified collection includes beta resource endpoints with explicit warnings that these are subject to change without notice. [source: S6, confidence: high]

## Related concepts
- [Amazon Ads Api](amazon-ads-api.md)
- [Api Authentication](api-authentication.md)

## Citations
[1] [Amazon Ads Postman Collections README](https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md) - S6, repo, checked 2026-08-11

## Changelog
- 2026-08-11: created from S6
