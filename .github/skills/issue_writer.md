# Issue Writing Guideline

## Before writing

- Search existing open and closed issues to avoid duplicates. Add relevant
  evidence to an existing issue when appropriate.
- Use the repository's issue template if one exists. Keep one actionable
  problem or feature per issue.
- Confirm facts from code, logs, tests, or an owner's report; label assumptions
  and unknowns. Do not include credentials, private URLs, user data, or
  sensitive logs. Report vulnerabilities through a private security channel
  rather than a public issue.

## Suggested structure

### Summary
Describe the problem or requested outcome and its impact.

### Context
Identify affected CriaEmbed behavior and relevant service versions or
dependencies, using sanitized examples. Link related issues or PRs.

### Reproduction or use case
For a bug, provide minimal steps, expected behavior, and observed behavior.
For a feature, describe the use case and current limitation.

### Acceptance criteria
List observable outcomes and relevant edge cases. Separate requirements from
optional implementation ideas and explicitly note out-of-scope work.

### Validation and open questions
Record checks already performed, their results and limitations, and the tests
needed to verify the change. Note provider cost, rate limits, integration
dependencies, or rollout constraints when relevant.

Before publishing, verify links and remove unsupported claims or sensitive data.
Creating or commenting on an issue requires an explicit request or approval.
