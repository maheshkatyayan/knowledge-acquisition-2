---
type: Measurement
title: "Campaign Reporting and Analytics"
description: "The reporting Amazon provides for measuring and optimising Sponsored Products campaigns."
tags: [reporting, analytics, measurement]
timestamp: "2026-08-11T00:00:00Z"
id: campaign-reporting
confidence: high
aliases: ["reporting", "advertising analytics"]
sources:
  - key: S1
    url: "https://advertising.amazon.com/solutions/products/sponsored-products"
    type: official-docs
    is_official: true
    last_checked: "2026-08-11"
  - key: S2
    url: "https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md"
    type: repo
    is_official: false
    last_checked: "2026-08-11"
related: [ad-placements, sponsored-products, amazon-ads-api]
---

## Overview
Reporting covers product, target, and placement performance in the Amazon Ads console. Programmatic access follows an asynchronous request-poll-download pattern rather than a synchronous query.

## Facts
- After a campaign launches, an advertiser can generate reports covering sales and performance of advertised products or targets. [source: S1, confidence: high]
- Reports break out how different ad placements are performing. [source: S1, confidence: high]
- Amazon positions these analytics as the basis for identifying successful tactics and optimising campaigns. [source: S1, confidence: high]
- Through the Amazon Ads API, campaign performance is retrieved as an asynchronous flow: create a report request, poll until the report completes, then download and parse it. [source: S2, confidence: high]

## Related concepts
- [Ad Placements](ad-placements.md)
- [Sponsored Products](sponsored-products.md)
- [Amazon Ads Api](amazon-ads-api.md)

## Citations
[1] [Sponsored Products overview, Amazon Ads](https://advertising.amazon.com/solutions/products/sponsored-products) - S1, official-docs, checked 2026-08-11
[2] [cprice70/amazonads-mcp README](https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md) - S2, repo, checked 2026-08-11

## Changelog
- 2026-08-11: created from S1 and S2
