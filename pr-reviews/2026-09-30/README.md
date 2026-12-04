# Open pull request review pack

Reviewed on 30 September 2026 against the head commits listed in each file. Scope: every open pull request in this repository. No open PR was authored by Dependabot or Trivy; Renovate PRs were therefore included.

Nothing was posted to GitHub.

Follow-up on 2 October 2026: the findings on PRs #192 and #193 were fixed, committed and pushed. Their individual review files record the resolution commits; both updated pipelines are green.

## Summary

| PR | Verdict | Main reason |
| --- | --- | --- |
| [#196](./pr-196.md) | Approve | Major MOJ Frontend update is build-compatible; CI is green |
| [#195](./pr-195.md) | Approve | Type-check plugin update is compatible; CI is green |
| [#193](./pr-193.md) | Request changes | Existing image tags are trusted without proving they match the release commit |
| [#192](./pr-192.md) | Request changes | Every map tile traverses three unrelated remote-backed middleware layers |
| [#185](./pr-185.md) | Approve | Node patch update; CI is green |
| [#175](./pr-175.md) | Approve | Upstream workflow update is compatible; CI is green |
| [#174](./pr-174.md) | Request changes | Redis 6 does not compile with the current integration |
| [#173](./pr-173.md) | Request changes | Package manifest and lockfile are inconsistent |
| [#164](./pr-164.md) | Request changes | Express 5 rejects an existing route declaration |
| [#142](./pr-142.md) | Request changes | Application Insights 3 silently disables telemetry behaviour used by the app |
| [#140](./pr-140.md) | Request changes | Chokidar 5 conflicts with Nunjucks and cannot be installed cleanly |
| [#54](./pr-54.md) | Request changes | The dependency rollup breaks unit-test module resolution |

## Suggested order

The low-risk green updates are #185, #195 and #175. #196 is also mergeable, but deserves a short browser smoke test because it crosses two major UI-library versions. Fix #192 and #193 before merging. The remaining red Renovate PRs should not be merged in their current form.
