# Pull Request Generation Guideline

## Preparation

- Review the full branch diff against the target base, related issues, and
  relevant test results; do not rely only on the latest commit.
- Use the repository's PR template if present. Otherwise use the format below.
- Describe what changed and why; distinguish verified results from planned or
  blocked checks. Never include secrets, private data, or sensitive logs.
- Link relevant issues; use a closing keyword only when the PR fully resolves
  that issue. Identify dependent service changes and deployment ordering.

## PR format

Start with one or two sentences summarizing the change and its purpose.

### Key Changes Include:

Group applicable changes under concise categories, such as **Logic &
Features**, **Optimizations**, **Stability & Hardening**, or **Environment &
DevOps**. Omit categories that do not apply.

### Impact:

Describe relevant effects on CriaEmbed, retrieval or web search, clients and
other CRIA services. Include compatibility, configuration, migration, rollback,
and operational implications where applicable; do not claim unmeasured gains.

### Extra:

- List exact tests and checks with results, skips, and limitations.
- Note documentation, dependent PRs, and remaining work.
- Identify any live-provider costs or integration tests not run.

Use an imperative, descriptive title. Drafting a description does not by itself
authorize creating or updating a PR.
