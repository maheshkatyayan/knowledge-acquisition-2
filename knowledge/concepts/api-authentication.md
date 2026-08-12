---
type: API Concept
title: "Authenticating an Amazon Ads Integration"
description: "What credentials an Amazon Ads client needs, where the two documented models disagree, and why."
tags: [auth, oauth, credentials]
timestamp: "2026-08-12T00:00:00Z"
id: api-authentication
confidence: medium
sources:
  - key: S2
    url: "https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md"
    type: repo
    is_official: false
    last_checked: "2026-08-11"
  - key: S3
    url: "https://raw.githubusercontent.com/MarketplaceAdPros/amazon-ads-mcp-server/main/README.md"
    type: repo
    is_official: false
    last_checked: "2026-08-11"
  - key: S6
    url: "https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-11"
  - key: S7
    url: "https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-12"
related: [amazon-ads-api, amazon-ads-mcp-servers, postman-collections, amazon-ads-events-api]
---

## Overview
There is no single answer to what credentials an Amazon Ads integration needs. It depends on whether the client talks to Amazon directly or through a vendor that holds the Amazon relationship on the user's behalf.

## Facts
- A direct integration authenticates with an Amazon Ads client ID, a client secret, and a refresh token obtained through an OAuth flow. [source: S2, confidence: high]
- Obtaining those credentials requires registering an application in the Amazon Ads developer centre. [source: S2, confidence: high]
- The region must be configured alongside the credentials, since the credentials are used against a region-specific endpoint. [source: S2, confidence: high]
- A brokered integration instead authenticates with a single bearer token issued by a third-party platform, and requires no Amazon Ads API credentials from the end user. [source: S3, confidence: high]
- Refresh tokens are long-lived credentials and both sources treat them as secrets that must not be committed to a repository. [source: S2, confidence: high]
- Postman collections use different header names for account context: the legacy collection uses `Amazon-Advertising-API-Scope: {{profileId}}`, while the unified collection uses `Amazon-Ads-AccountId: {{accountId}}`. [source: S6, confidence: high]
- Both Postman collections share OAuth configuration and token management through a common authentication workflow in the Auth folder. [source: S6, confidence: high]
- Postman collections require secret variables including `client_secret`, `access_token`, and `refresh_token`, which must be stored securely and not committed to repositories. [source: S6, confidence: high]
- A direct-OAuth client fetches its access token from `https://api.amazon.com/auth/o2/token` using the client ID, client secret, and refresh token, and caches it for 55 minutes with a 5-minute expiry buffer before refreshing. [source: S7, confidence: high]

## Disagreements
- S2 says its MCP integration requires the user's Amazon client ID, client secret, and refresh token; S3 says its MCP integration uses only a vendor-issued bearer token and no Amazon credentials. The merger initially treats these as incompatible credential contracts. S7 then supplies an authoritative boundary because it is published under Amazon's own `amzn` organization and documents the direct OAuth token flow. The resolved document therefore keeps both claims but scopes them: S2 is a direct-OAuth model, while S3 is a brokered vendor model. The Amazon-owned source wins on the direct Amazon API question; it does not erase the vendor's separate credential contract. This is the conflict-resolution result, rather than an unsupported claim that the two repositories describe the same integration.

## Related concepts
- [Amazon Ads Api](amazon-ads-api.md)
- [Amazon Ads Mcp Servers](amazon-ads-mcp-servers.md)
- [Postman Collections](postman-collections.md)
- [Amazon Ads Events Api](amazon-ads-events-api.md)

## Citations
[1] [cprice70/amazonads-mcp README](https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md) - S2, repo, checked 2026-08-11
[2] [MarketplaceAdPros/amazon-ads-mcp-server README](https://raw.githubusercontent.com/MarketplaceAdPros/amazon-ads-mcp-server/main/README.md) - S3, repo, checked 2026-08-11
[3] [Amazon Ads Postman Collections README](https://raw.githubusercontent.com/amzn/ads-advanced-tools-docs/main/postman/README.md) - S6, repo, checked 2026-08-11
[4] [amzn/ads-capi-gtm-auth README](https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md) - S7, repo, checked 2026-08-12

## Changelog
- 2026-08-12: resolved the S2/S3 credential-model disagreement using the Amazon-owned S7 OAuth implementation as the authoritative direct-integration reference
- 2026-08-12: updated with token endpoint and caching behavior from S7
- 2026-08-11: updated with Postman-specific authentication details from S6
- 2026-08-11: created from S2 and S3
