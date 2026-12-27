# Core

1. Put these files in a GitHub repository (package.json at the top level).
2. In Render choose New > Blueprint and pick the repository.
3. When asked for DATABASE_URL, paste the connection string of the Neon project "core"
   (Neon console > core > Connect). Never commit it to GitHub.

Each push to GitHub redeploys the site.

## Files
Server files sit at the top level. Everything the browser loads goes in `public/`.

## Windows app
Players download `public/download/Core.exe` from a game's page. Playing only works in the app.
The app opens https://core-ihpe.onrender.com in its own window, so site updates need no new download.
Opening it once lets the website Play button launch it through a core:// link.
Its source is in `app/`.

## Shop items
Items are listed in `items.js` and drawn in `public/avatar.js`. Admins make items limited on the Admin page.

## CoreX studio
The studio lives in `public/studio/`. Its Windows app is `public/download/CoreX.exe` (source in `studio-app/`).

## CoreX scripts
Scripts are written in Lua and run on each player's computer (nothing is synced between players yet).
Script, LocalScript (has `game.Players.LocalPlayer`) and ModuleScript (`require`).
- Parts: `workspace.Name`, `Position`, `Size`, `Rotation`, `Color`, `Material`, `Transparency`, `CanCollide`, `Touched`, `:Destroy()`
- Lights: `Brightness`, `Range`, `Enabled`
- Player: `hit.Parent:FindFirstChild("Humanoid")`, then `WalkSpeed`, `JumpPower`, `Health`, `:TakeDamage(n)`
- Also: `Vector3.new`, `Color3.fromRGB`, `task.wait`, `task.spawn`, `RunService.Heartbeat`, `print`
Luau extras such as `+=` and type annotations don't work, and there is no `Instance.new` yet.
