# crm-pull (Edge Function)

Read-only, admin-only proxy: logs in to the CRM with the CRM_USER / CRM_PASS secrets, reads the Territory visits and GPS reports, returns their HTML.
The Hub page "Upload visits > Pull from CRM" parses that HTML with the same code as a manual file upload.

Secrets (Supabase > Edge Functions > Secrets, never in chat or git): CRM_USER, CRM_PASS. Optional: CRM_ATYPE (default admin), CRM_BASE_URL.
Deploy: dashboard > Edge Functions > Deploy a new function > name `crm-pull` > paste index.ts (keep "Verify JWT" on).

## A rep's own pull (`{ "self": true }`, SQL 139)
The Rep Portal button "Pull my visits". The rep comes from his login (`portal_pull_begin`), at most 3 pulls a day. The function reads his visits, GPS and leaves
with `emp=<his CRM id>`, keeps only the rows he owns and writes them with the service role (`rep_pull_load`, `rep_pull_finish`). The browser never sends rows.
It imports the parsers from `src/`, so deploy with the workflow "Deploy crm-pull", not by pasting index.ts in the dashboard.
