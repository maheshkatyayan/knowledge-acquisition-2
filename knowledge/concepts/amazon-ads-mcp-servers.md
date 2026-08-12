---
type: Integration
title: "Amazon Ads MCP Servers"
description: "Model Context Protocol servers that expose Amazon Ads data and operations to AI agents."
tags: [mcp, agents, integration]
timestamp: "2026-08-11T00:00:00Z"
id: amazon-ads-mcp-servers
confidence: medium
aliases: ["MCP servers", "Amazon Ads MCP"]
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
  - key: S4
    url: "https://pypi.org/pypi/amazon-ads-mcp/json"
    type: mcp-listing
    is_official: false
    last_checked: "2026-08-11"
related: [amazon-ads-api, api-authentication]
---

## Overview
Several unaffiliated MCP servers target the Amazon Ads API. They differ substantially in tool surface, product coverage, distribution model, and how much of the tool catalogue they load into context.

## Facts
- Multiple independent MCP servers wrap the Amazon Ads API, distributed as Node packages, Python packages, and hosted HTTP endpoints. [source: S2+S3+S4, confidence: high]
- One implementation exposes seven tools: get_profiles, get_campaigns, get_campaign_performance, get_keywords, update_keyword_bid, create_campaign, and get_product_ads. [source: S2, confidence: high]
- That implementation reports full support for Sponsored Products campaigns, keywords, and product ads, and partial support for Sponsored Brands and Sponsored Display. [source: S2, confidence: high]
- Another implementation exposes Sponsored Products, Sponsored Brands, and Sponsored Display resources including campaigns, ad groups, keywords, product ads, and targeting, and is also offered as a streamable HTTP endpoint. [source: S3, confidence: high]
- The amazon-ads-mcp Python package is published under the MIT licence and requires Python 3.10 or later. [source: S4, confidence: high]
- A code mode is available that replaces the full tool catalogue with four discovery meta-tools, reported as reducing tools in context from 55 to 4 and token use from roughly 32,000 to roughly 470. [source: S4, confidence: medium]
- The published token-reduction figures are described by the source as illustrative for a representative catalogue, and vary with configuration, server version, and tokenizer. [source: S4, confidence: high]

## Related concepts
- [Amazon Ads Api](amazon-ads-api.md)
- [Api Authentication](api-authentication.md)

## Citations
[1] [cprice70/amazonads-mcp README](https://raw.githubusercontent.com/cprice70/amazonads-mcp/main/README.md) - S2, repo, checked 2026-08-11
[2] [MarketplaceAdPros/amazon-ads-mcp-server README](https://raw.githubusercontent.com/MarketplaceAdPros/amazon-ads-mcp-server/main/README.md) - S3, repo, checked 2026-08-11
[3] [amazon-ads-mcp on PyPI](https://pypi.org/pypi/amazon-ads-mcp/json) - S4, mcp-listing, checked 2026-08-11

## Changelog
- 2026-08-11: created from S2 and S3 and S4
