# Fractal Space: notes for Claude

## Releases (same strategy as Star Escape)

- Every Dance Party Games game releases the way Star Escape (kriogenx0/star_escape) does. Work and push
  on `main`: pushes to `main` only test and build (image `:sha-<commit>`) and never change https://fractalspace.org.
- Release only when Alex says "release": push the next semver tag on `main`
  (`git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`). Patch for fixes, minor for new features,
  major only when Alex says; ask if unsure. The tag's run of `.github/workflows/image.yml` tests and builds
  that commit, publishes `:vX.Y.Z`, pins the Coolify app to the release, deploys it and creates the
  GitHub Release.
- Roll back or retry: run the workflow by hand on an existing tag (`gh workflow run image.yml --ref vX.Y.Z`).
  Don't change the Coolify app's image tag or redeploy it by hand except to roll back.
