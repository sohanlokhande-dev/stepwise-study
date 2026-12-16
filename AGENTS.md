<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Galti Guru architecture rules

- **Maths decides, AI explains.** `src/lib/tutor/check.ts` (mathjs, deterministic) finds the wrong line; the model only transcribes, models the problem and words the feedback. Why: the wrong step must be verified, not an LLM opinion.
- **Every solved problem is verified** by substituting the model's solution into its equations (`verifySolution`) before an attempt is saved. Why: unverified answers must never drive tutoring.
- **Answers live in `attempt_secrets`, service role only.** `attempts`, `turns` and secrets are written only in `src/lib/tutor/service.server.ts`; the browser has SELECT only. Why: students must not be able to read answers or fake try/hint counts.
- **The reveal gate is `canReveal` in `src/lib/tutor/rules.ts`, enforced in `revealAnswer` on the server**, and all tutor text passes `leaksAnswer` before it is stored. Why: jailbreaks of the model must not leak answers.
- **Misconceptions are a fixed tag list** in `rules.ts`; teacher counts are SQL aggregates (`class_misconceptions`). Why: stable clusters without extra AI calls.
- **Role, class creation and joining go through SQL functions** (`choose_role`, `create_class`, `join_class`). Why: no direct client writes to roles or membership.
- **No Redis**: all state is in the Lovable Cloud Postgres database. Why: this stack has no Redis and the app does not need a cache.
- Photos and audio are sent to the AI and not stored. Why: less private data kept.
