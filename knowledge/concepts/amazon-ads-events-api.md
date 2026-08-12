---
type: Measurement
title: "Amazon Ads Events API (Server-Side Conversions)"
description: "Server-to-server conversion tracking for Amazon Ads: what a call requires, how match keys are hashed, and how it deduplicates against client-side tracking."
tags: [events-api, conversions-api, measurement, attribution, gtm]
timestamp: "2026-08-12T00:00:00Z"
id: amazon-ads-events-api
confidence: high
aliases: ["Amazon CAPI", "Conversions API", "Amazon Events API"]
sources:
  - key: S1
    url: "https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-12"
  - key: S2
    url: "https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-12"
  - key: S3
    url: "https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md"
    type: repo
    is_official: true
    last_checked: "2026-08-12"
related: [api-authentication, amazon-ads-api]
---

## Overview
The Amazon Ads Events API is a server-side conversion-tracking API: an advertiser's
backend (commonly a Google Tag Manager server container) sends conversion events
directly to Amazon, attributing them back to ad exposure via match keys, as a
complement or replacement for client-side pixel tracking.

## Facts
- At least one match key is required for an Events API call to fire; match keys are what attribute a conversion to an ad impression. [source: S1, confidence: high]
- Supported match key types include email, phone, first/last name, street address, city, state, postal code, Mobile Ad ID (MAID), RAMP ID, Match ID, Real ID (AXM), Merkle ID, Kantar ID, and full IP address. [source: S1, confidence: high]
- Raw (unhashed) PII match keys such as email and phone are normalized (lowercased, trimmed) and SHA-256 hashed before being sent to Amazon; pre-hashed 64-character SHA-256 hex values are detected and passed through without re-hashing. [source: S1, confidence: high]
- Non-PII identifiers (MAID, RAMP ID, Match ID, Real ID, Merkle ID, Kantar ID, full IP address) are sent to the Events API as-is, with no hashing applied. [source: S1, confidence: high]
- The Currency Code and Units Sold fields are restricted to the "Off-Amazon Purchases" conversion type by the API spec. [source: S1, confidence: high]
- Event names are limited to 256 characters and must not contain special characters. [source: S1, confidence: high]
- The Account ID required for an Events API call is the advertiser's 18-digit DSP Advertiser ID, found in Amazon DSP under Campaign Manager -> Advertisers. [source: S1, confidence: high]
- For EU/UK traffic, the Events API requires at least one consent signal before it will fire: TCF (IAB TCF v2.2 string), GPP (Global Privacy Platform string), or direct Amazon consent signals for ad storage and user data. If more than one signal is present, TCF takes precedence. [source: S1, confidence: high]
- Deduplication between a client-side Amazon Ad Tag and the server-side Events API is done by sharing one stable Event ID (such as a transaction or order ID) across both. [source: S1, confidence: high]
- Event Time must be supplied in ISO-8601 format (`YYYY-MM-DDThh:mm:ssZ`); if no timestamp is supplied, the current server time is used automatically. [source: S3, confidence: high]
- Authentication reuses the standard Amazon Ads API OAuth credentials (client ID, client secret, refresh token); see [Authenticating an Amazon Ads Integration](api-authentication.md) for the token endpoint and caching behavior. [source: S2, confidence: high]

## Related concepts
- [Api Authentication](api-authentication.md)
- [Amazon Ads Api](amazon-ads-api.md)

## Citations
[1] [amzn/ads-events-api-gtm-tag README](https://raw.githubusercontent.com/amzn/ads-events-api-gtm-tag/main/README.md) - S1, repo, checked 2026-08-12
[2] [amzn/ads-capi-gtm-auth README](https://raw.githubusercontent.com/amzn/ads-capi-gtm-auth/main/README.md) - S2, repo, checked 2026-08-12
[3] [amzn/ads-capi-gtm-timestamp README](https://raw.githubusercontent.com/amzn/ads-capi-gtm-timestamp/main/README.md) - S3, repo, checked 2026-08-12

## Changelog
- 2026-08-12: created from S1, S2, S3
