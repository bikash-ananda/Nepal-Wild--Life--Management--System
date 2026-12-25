# Legacy deployment guide — retired

This document describes a former Contabo deployment and is retained only as a historical pointer. Do not use its server addresses, DNS records, firewall instructions, or deployment commands for production.

## Current production deployment

- Provider: Microsoft Azure Ubuntu VM
- Checkout: `/opt/wlms`
- Public hostname: `wildlifemanagement.nicnepal.org`
- Public IPv4: `20.200.175.72`
- Deployment source of truth: [Azure deployment runbook](AZURE_DEPLOYMENT_RUNBOOK.md)
- Guarded deployment helper: `infra/deploy/azure-wlms-deploy.sh`
- Production deployment is performed through the GitHub Actions workflow after required checks pass.

Use only the Azure runbook for current DNS, firewall, Caddy, environment, backup, and deployment procedures. Never copy credentials or private environment values into documentation or Git.
