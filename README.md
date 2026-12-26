# Core

1. Put these files in a GitHub repository (package.json at the top level).
2. In Render choose New > Blueprint and pick the repository.
3. When asked for DATABASE_URL, paste the connection string of the Neon project "core"
   (Neon console > core > Connect). Never commit it to GitHub.

Each push to GitHub redeploys the site.

## Files
Server files sit at the top level. Everything the browser loads goes in `public/`.

## Install as an app
Open the live site and press Install on the Home page.
On iPhone or iPad, open it in Safari, tap Share, then Add to Home Screen.
