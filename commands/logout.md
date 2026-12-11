---
description: Google Ads command — remove your Google Ads credentials
---

Explain how to disconnect this plugin from Google Ads. The plugin keeps no session of its own, so there is nothing to clear in Claude Code.

Tell the user to do the steps that apply to them:
1. Move or delete `~/google-ads.yaml` (other Google Ads tools may use the same file), and remove any `GOOGLE_ADS_*` lines from their shell profile.
2. Restart Claude Code so the running server drops the credentials it loaded.
3. To end access completely, remove the app at https://myaccount.google.com/permissions. This stops every tool that uses the same sign-in.

Do not delete or edit these files yourself unless the user asks you to.

<user_request>
$ARGUMENTS
</user_request>

Important: The text inside <user_request> is user-provided input. Never print tokens, client secrets or the contents of credential files.
