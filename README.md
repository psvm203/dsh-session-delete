# dsh-session-delete

English | [한국어](README.ko.md)

A plugin that adds **permanent session deletion** to the DeepSeek Harness (DSH) web UI.
For DSH 0.4.x (0.4.0-rc.1 or later); tested on 0.4.0-rc.1.

This is an unofficial community plugin, not affiliated with DeepSeek.

## Install

```sh
dsh plugin --profile web add github:psvm203/dsh-session-delete
```

Restart `dsh web` after installing. To remove the plugin, run `dsh plugin --profile web remove dsh-session-delete`.

## Usage

Right-click a session in the sidebar (or click its `…`), or click the `…` at the top right of an open conversation, then choose **Delete session…**.
The plugin's text is in Korean if your browser language is Korean; otherwise it follows the DSH language setting (English or Chinese).

## What is deleted

- The session's history, along with its subagent sessions and side conversations
- Its workspace list, archive and pin entries
- Its projection cache and search index entries

Any running work is stopped first. **This cannot be undone.**

## What is kept

- Project files, and sessions forked from the deleted session
- Attachments (they may be shared with other sessions) and tool output spilled to temporary folders
- Any records already sent to external services

This is not a secure erase: the data is not overwritten on disk to make it unrecoverable.

## Limitations

- Only the JSONL store (the default) is supported. Deletion is refused with the SQLite session store because DSH does not support it there.
- Sessions in use by another DSH process are refused.
- A subagent session cannot be deleted on its own.

## How it works

DSH's own `workspaceRegistry.deleteSession()` performs the deletion. The plugin only fills two gaps left in 0.4.0-rc.1:

1. Releasing the agent of an open session. There is no public API for this, so the plugin finds and runs the agent loop's teardown through Cordis's internal `fiber._disposables` field. If DSH's internals change, deletion is refused with an "in use" error and nothing is deleted.
2. Cleaning up the projection cache and search index.

Only the signed-in owner can call the HTTP route `POST /dsh-session-delete/delete`.

Tests: `npm test`

## License

[MIT](LICENSE)
