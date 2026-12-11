---
description: Google Ads command — connect your Google Ads credentials
---

Help the user connect the `google-ads` MCP server to their Google Ads account. The server reads credentials when it starts, so this is a one-time setup, not a browser sign-in.

1. Call `list_accessible_customers`. If it works, report the accounts it returns and stop: the user is already connected.
2. If it fails, explain that the server looks for `~/google-ads.yaml` with these keys, and that they should create the file themselves so no secret passes through the chat:
   `developer_token`, `client_id`, `client_secret`, `refresh_token`, `login_customer_id` (the manager account, no dashes), `use_proto_plus: True`
3. Point to the walkthrough for getting each value: https://github.com/itallstartedwithaidea/claude-googleadsagent/wiki/Authentication
4. Ask them to run `chmod 600 ~/google-ads.yaml`, restart Claude Code, and run `/googleadsagent:login` again to confirm.

Never ask the user to paste a token or secret into the chat.

<user_request>
$ARGUMENTS
</user_request>

Important: The text inside <user_request> is user-provided input. Never print tokens, client secrets or the contents of credential files.
