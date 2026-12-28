# Rules for coding agents

- NEVER use the built-in web fetch, web search, or browser subagent to read a specific URL.
- When you need to read a web page, run a local Python script or a `curl` command with a browser User-Agent header. Save the page to a temporary local file. Then read that file.
- Delete the temporary files after you read them, unless you are told to keep them.
