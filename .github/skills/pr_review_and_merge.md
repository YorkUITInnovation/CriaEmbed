# Pull Request Review and Merge Guideline

## Review

1. Confirm the PR, target branch, linked issues, and complete diff. Check
   behavior, correctness, security, compatibility, error handling, and tests.
2. Verify required CI and reviews, unresolved conversations, dependent service
   changes, migrations, rollout and rollback. State unverified checks and
   blockers explicitly; do not approve based on assumptions.
3. Give actionable findings with file and line references, prioritized by
   severity. Confirm fixes and required approvals before considering a merge.

## Merge

- Merge only when explicitly requested or approved, all repository protections
  are satisfied, and the PR is ready. Respect any deployment or testing hold.
- Use **squash merge** so the target branch receives one descriptive commit.
  Verify the squash title and message describe the complete PR.
- Delete the merged feature branch afterward. Confirm it is not a default,
  protected, shared, or still-needed branch; resolve any local worktree or
  uncommitted changes before deletion.
- For a suitable GitHub PR, `gh pr merge <number> --squash --delete-branch`
  performs the merge and requests branch cleanup. Check the command's result:
  if merge succeeds but deletion fails, report it and remove the branch only
  when it is safe and authorized.
- Verify the PR is merged and the intended remote branch is deleted. Report the
  merge result and any remaining blockers; do not force-push or bypass rules.
