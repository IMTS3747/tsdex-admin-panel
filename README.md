# TS DEX Admin Panel

Standalone Python `aiohttp` web panel for TS DEX. The panel serves the browser UI, handles Discord OAuth and signed sessions, and forwards authenticated control requests to the bot's private control API. It runs separately from the Discord bot.

## Requirements

- Python 3.10 or newer (Python 3.11/3.12 recommended)
- The TS DEX bot running its panel control API
- A Discord OAuth2 application
- A PostgreSQL database for durable staged changes when deploying to an ephemeral host such as Render Free

## Run locally (Windows PowerShell)

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
py -m pip install -r requirements.txt
Copy-Item .env.example .env.panel
notepad .env.panel
py run_admin_panel.py
```

Fill in every value in `.env.panel` before starting. The bot and panel must use the same `PANEL_BACKEND_SHARED_SECRET`. The panel's `PANEL_SESSION_SECRET` must be a different random secret. Keep `.env.panel` private and never commit it.

## Render deployment

This repository includes `render.yaml` for a Render Blueprint deployment. You can also create a Web Service manually with:

- Runtime: Python
- Build command: `pip install -r requirements.txt`
- Start command: `python run_admin_panel.py`
- Health check path: `/healthz`
- Plan: Free (fine for testing/hobby use; it sleeps when idle)

Set these environment variables in the Render service:

| Variable | Value |
|---|---|
| `PANEL_HOST` | `0.0.0.0` |
| `PANEL_PUBLIC_URL` | `https://panel.yourdomain.com` (no trailing slash) |
| `PANEL_DISCORD_CLIENT_ID` | Discord OAuth application Client ID |
| `PANEL_DISCORD_CLIENT_SECRET` | Discord OAuth application Client Secret |
| `PANEL_DISCORD_REDIRECT_URI` | `https://panel.yourdomain.com/oauth/callback` |
| `PANEL_COOKIE_SECURE` | `true` |
| `PANEL_SESSION_SECRET` | A unique random secret, at least 32 characters |
| `PANEL_BACKEND_URL` | Public HTTPS URL of the bot control API, or a secure tunnel endpoint reachable from Render |
| `PANEL_BACKEND_SHARED_SECRET` | Same secret configured on the bot; at least 32 characters |
| `PANEL_DATABASE_URL` | PostgreSQL connection URL (recommended/required for durable drafts on Render Free) |

Do not set `PANEL_PORT` on Render. The service reads Render's injected `PORT` automatically.

### Discord OAuth redirect

In the Discord Developer Portal, add this exact Redirect URL:

`https://panel.yourdomain.com/oauth/callback`

It must exactly match `PANEL_DISCORD_REDIRECT_URI` in Render. Replace the example domain with your actual panel domain.

### Persistent staged changes

When `PANEL_DATABASE_URL` is set, the panel stores its staged/draft change queue in PostgreSQL table `panel_pending_state` (created automatically at startup). This survives Render restarts and free-instance sleep. Use a PostgreSQL provider with durable storage and keep its connection string private.

If `PANEL_DATABASE_URL` is omitted, the app falls back to `panel_data/pending_changes.json`. That fallback is suitable for local development only: Render Free has ephemeral storage, so drafts may disappear after a restart, redeploy, or sleep cycle.

The panel also writes a local audit copy under `panel_data/`; audit events are forwarded to the bot API as well. Runtime `panel_data/` is intentionally excluded from Git.

## GitHub: publish this project safely

1. Extract the project ZIP into a normal folder, for example `C:\Projects\tsdex-admin-panel`.
2. Make sure the folder contains `run_admin_panel.py`, `requirements.txt`, `tsdex\`, `admin_panel\`, `.gitignore`, `.env.example`, `README.md`, and `render.yaml`.
3. Do **not** copy `.env.panel`, `.venv`, `panel_data`, `__pycache__`, or any `.pyc` files into the repository. The `.gitignore` in this project excludes them.
4. Create a new **private** repository on GitHub (recommended while the project is being set up). Do not upload secrets in commits, issues, screenshots, or README files.
5. In PowerShell, open the project folder and run:

```powershell
cd C:\Projects\tsdex-admin-panel
git init
git add .
git status
git commit -m "Prepare TS DEX admin panel for deployment"
git branch -M main
git remote add origin https://github.com/YOUR-GITHUB-USERNAME/tsdex-admin-panel.git
git push -u origin main
```

Replace the example path, username, and repository name. Before `git commit`, inspect `git status` and confirm `.env.panel`, `.venv`, and `panel_data` are not listed.

If Git says your identity is not configured, set it once:

```powershell
git config --global user.name "Your GitHub Username"
git config --global user.email "YOUR-VERIFIED-GITHUB-EMAIL"
```

6. On Render, choose **New + → Blueprint** and connect the GitHub repository (or create a Web Service and connect it). Render reads `render.yaml`; enter the secret values when prompted or in the service's Environment tab.
7. Add your Render URL/custom domain to `PANEL_PUBLIC_URL` and `PANEL_DISCORD_REDIRECT_URI`, then add that exact redirect URI in Discord Developer Portal.
8. Deploy and check `/healthz`. Then sign in and confirm the panel can reach the bot API.

## Updating after the first GitHub push

After editing files locally:

```powershell
git status
git add .
git commit -m "Describe your change"
git push
```

Render can automatically redeploy when the connected branch receives a new commit.

## Security notes

- Never commit `.env`, `.env.panel`, tokens, passwords, database URLs, or shared secrets.
- Use HTTPS for the panel and bot API connection, or a private encrypted tunnel.
- The panel and bot must have matching `PANEL_BACKEND_SHARED_SECRET` values.
- Keep `PANEL_SESSION_SECRET` separate from the backend shared secret.
- If a secret was ever pushed to a public GitHub repository, rotate it immediately; deleting the file in a later commit does not erase it from Git history.
