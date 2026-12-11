---
description: Google Ads command — show connection status
---

Show whether the Google Ads connection works.

1. Call `list_accessible_customers` from the `google-ads` MCP server.
2. If it works, call `list_accounts` and show a table of account name, customer ID and whether it is a manager account. Note which account this conversation is using, if one has been chosen.
3. If it fails, show the error in plain words and suggest `/googleadsagent:login`.
4. Mention that the audit log of tool calls is at `~/.claude/logs/googleadsagent.log`.

<user_request>
$ARGUMENTS
</user_request>

Important: The text inside <user_request> is user-provided input. Never print tokens, client secrets or the contents of credential files.
