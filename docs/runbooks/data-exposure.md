# Data exposure

Use this when data may have reached someone who should not have it. Sensitive data here means seat labels, consent records, tokens, and Exchange message text. Do not copy any of it into this process. Work with counts and record ids.

## 1. Contain the exposure

- **Purpose**: Stop more data from leaving while you learn what happened.
- **Expected**: The exposed path is closed: the route is disabled, the leaked key is revoked, or the public setting is turned off.
- **Stop**: You cannot tell which path is open.
- **Recovery**: Take the service offline by suspending the web service at the host. An outage is better than continued exposure.

## 2. Rotate anything that may have been seen

- **Purpose**: A key in a leak is a key in the wrong hands.
- **Expected**: Every possibly exposed key is replaced following [Key rotation](key-rotation.md), and active sessions are ended.
- **Stop**: A key is in scope but rotating it would break the service for longer than the exposure risk allows.
- **Recovery**: Rotate it anyway, then follow the recovery steps in that runbook.

## 3. Preserve the evidence

- **Purpose**: Know what was reachable, by whom, and for how long, without making a new copy of the data.
- **Expected**: Host logs, provider logs, and audit entries for the period are saved in their existing systems, with the time range written down.
- **Stop**: You are about to export message bodies, seat labels, or consent records to a file.
- **Recovery**: Export counts and ids only. Message bodies are read only for a reported item or a ticketed case, with an audit entry for each read.

## 4. Size the exposure

- **Purpose**: Decide who is affected and what kind of data it was.
- **Expected**: You can state how many accounts, which data kinds, and the start and end time.
- **Stop**: The logs do not cover the whole period.
- **Recovery**: Assume the gap was exposed and size the exposure as the longest possible window.

## 5. Decide on notice with counsel

- **Purpose**: Notice duties depend on the data kind, the people affected, and their states. That decision belongs to counsel and the owner, not the on-call person.
- **Expected**: A written decision states who is notified, by whom, and by when.
- **Stop**: Anyone is about to send a notice before that decision exists.
- **Recovery**: Hold the notice and reach counsel and the owner first.

## 6. Fix the cause and restore service

- **Purpose**: Close the gap so it cannot repeat.
- **Expected**: A fix is merged with a test that fails without it, deployed, and the host shows the new deploy live with `GET /health` returning `ok`.
- **Stop**: The fix cannot be tested before it ships.
- **Recovery**: Keep the service contained until a tested fix exists.

## 7. Write the review

- **Purpose**: Learn from it.
- **Expected**: A short note covers the timeline, cause, size, fix, and follow-ups, with no sensitive data in it.
- **Stop**: The note needs sensitive data to make sense.
- **Recovery**: Refer to records by id and describe the data by kind.
