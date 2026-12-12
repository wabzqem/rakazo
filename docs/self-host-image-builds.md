# Build self-host images on GitHub

The **Build self-host app image** workflow builds only the app image for `linux/amd64` on
GitHub's runners. The same image runs API, worker, web and supervisor. It does not build the
computer or updater images and does not deploy to a server.

This fork-only workflow is deliberately separate from the upstream feature branches.

## Build

Open **Actions → Build self-host app image → Run workflow**. Run the workflow from `main`,
then set **source_ref** to the branch, tag or commit to build, such as `feat/gpt-live-ios`.
Only references in this repository are accepted by checkout. Fork Actions may need enabling
on the Actions page before the workflow appears.

The workflow uses `GITHUB_TOKEN` with package write permission; no registry secret is required.
It reuses Docker build layers across runs, checks for credentials in the resulting image, and
verifies the embedded source revision before publishing. The first build will take longer.

Images are published as `ghcr.io/<owner>/<repository>/app:sha-<full-source-commit>`. The run's
summary also gives the image digest. Use that digest for a fixed deployment and rollback;
rebuilding the same source commit can update its tag with newer system packages.

GHCR packages are initially private. To allow unauthenticated pulls of a public-source image,
change the package's visibility to public in its package settings. Alternatively, authenticate
the server to GHCR with a token that can read that package. Never put registry tokens in Compose
files, the source tree or build arguments.

## Deploy

Pull the image while the existing application is still running:

```bash
docker pull ghcr.io/example/rakazo/app@sha256:REPLACE_WITH_RUN_SUMMARY_DIGEST
```

In the last Compose override, set the `image` for `api`, `worker`, `web` and `supervisor` to
that digest. Remove any local `build` directives for these services. Keep deployment credentials
and `PHONE_CALLS_ENABLED=true` in the existing server configuration.

Use the same Compose project name, environment file and override files as the running deployment.
After pulling, recreate only the application services with `up -d --no-deps --pull never
--force-recreate api worker web supervisor`. Keep the previous digest for rollback. Do not run
`down -v`; the database and storage volumes must remain in place.
