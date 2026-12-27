# Commit attribution for SaaS ports

Migration commits that port or adapt SpotiQueue Prod code into this OSS tree must include the following in the **commit message body** (after the subject line):

```text
Ported with AI assistance from Production SpotiQueue into this OSS tree.
AI was used to adapt features here from the human code faster than a full manual port.
This was done as a majority of the SaaS code was incompatible with the OSS code, since the program underwent a major rewrite
```

Use a short subject line as usual. Include this body on each substantive port commit. Skip it for typo-only or doc-only edits unless the owner asks otherwise.

Full migration context: [`plans/SAAS_TO_OSS_MIGRATION.md`](plans/SAAS_TO_OSS_MIGRATION.md).