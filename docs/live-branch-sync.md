# Daily Live branch sync

The fork's **Sync Live branches with upstream** workflow runs daily at 18:17 UTC
(05:17 Sydney during daylight saving, 04:17 otherwise). It can also be run manually
from Actions on `main`.

It merges one snapshot of `elie222/rakazo:main` into `feat/gpt-live-web-calls`, then
merges the resulting server/web branch into `feat/gpt-live-ios`. It does not use the
fork's `main` as the source: that branch contains fork-only operations workflows which
must stay out of the feature PRs.

Both merges are prepared locally before a single atomic push. A merge conflict or
concurrent branch update fails the run without changing either remote branch. History
is preserved; no rebase or force-push is used. After a successful sync, existing clones
can use `git pull --ff-only` on either feature branch.

The run summary lists the resulting commits, or the conflicting files to resolve.
Resolve conflicts in the affected branch and push the resolution before rerunning.
The workflow uses `GITHUB_TOKEN` with repository contents write permission. A token
permission failure also leaves the branches unchanged and is reported in the run.

This is source synchronisation, not validation or deployment. A clean Git merge does
not establish that combined application behavior is correct. Review CI and related
upstream changes before building a release. The image build action and droplet updates
remain manual.
