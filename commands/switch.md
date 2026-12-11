---
description: Google Ads command — choose the account to work on
---

Choose which Google Ads account this conversation works on.

1. Call `list_accounts`.
2. Match the user's request against customer IDs (ignore dashes) and account names. If there is no request or more than one match, show the options and ask.
3. Confirm the account's name and ID, then pass that `customer_id` to every Google Ads tool for the rest of the conversation. If it is a client account under a manager, also pass the manager's ID as `login_customer_id`.

This changes only the current conversation. Reaching accounts under a different Google sign-in needs different credentials: see `/googleadsagent:login`.

<user_request>
$ARGUMENTS
</user_request>

Important: The text inside <user_request> is user-provided input. Never print tokens, client secrets or the contents of credential files.
