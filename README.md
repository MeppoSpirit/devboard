# Dev Board

Kanban board for two devs: **Ideas → To do → Wyatt / Both / Sam → Finished**.
Type tags colour the card, level tags colour the border. Cards can be split into
attached parts that live in different columns and merge back when every part is finished.
Finished work drops into a searchable archive. Two themes: **kawaii** and **liminal**.

## Deploy to Vercel (about 5 minutes)

1. Push this folder to a GitHub repo (or run `npx vercel` from inside it).
2. In Vercel, **Add New → Project**, import the repo. Framework is detected as Next.js.
3. Before the first deploy, open **Settings → Environment Variables** and add:
   - `BOARD_PASSWORD`: the password you and Sam will type
   - `API_KEY`: a long random string (`openssl rand -hex 24`)
   - `NEXT_PUBLIC_BOARD_NAME` (optional): e.g. `Backrooms Dev Board`
4. Open **Storage → Create / Connect → Upstash (Redis)**, pick the free plan, connect it to the project.
   This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
5. **Redeploy** (Deployments → ⋯ → Redeploy) so the new variables are picked up.

## Local dev

```bash
npm install
npm run dev      # http://localhost:3000, stores data in .data/board.json, no password
```

## Using the board

- Click **+ add card** at the bottom of a column. Drag cards between columns or to reorder.
- Click a card to edit the title, details, type, level and column.
- **Split into parts** (in the card editor): each part becomes an attached piece you can drag
  to Wyatt, Sam or Both on its own. The pips show how many parts are finished. When the last part
  hits Finished, the card merges and is done. **Merge back into one card** undoes a split.
- Drop anything on the jar / EXIT sign to finish it. Click it to search the archive and reopen cards.
- **Tags** edits types and levels and their colours. **Report** shows monthly metrics and copies a markdown summary.
- Press `/` to filter the open cards.
- The switch in the top right flips between themes (saved per browser).

## Connect Claude (so you can say "add a card for…" or "report on last month")

In Claude: **Settings → Connectors → Add custom connector**

- Name: `Dev Board`
- URL: `https://YOUR-APP.vercel.app/api/mcp/YOUR_API_KEY`

The key in the URL is the password, so don't share that link.
Tools: `get_board`, `search_finished`, `create_card`, `update_card`, `move_card`, `split_card`,
`move_part`, `merge_card`, `delete_card`, `add_tag`, `report`.

## HTTP API (scripts, Claude Code, Unreal editor utilities)

Send `Authorization: Bearer $API_KEY` with every request.

| Method | Path | |
|---|---|---|
| GET | `/api/board` | open cards + tags |
| POST | `/api/action` | one action, JSON body (see below) |
| GET | `/api/done?q=audio` | search finished cards |
| GET | `/api/report?month=2026-11` | metrics JSON (`&format=md` for markdown) |

Actions (`type` field): `create`, `update`, `move`, `split`, `addPart`, `updatePart`, `movePart`,
`removePart`, `merge`, `reopen`, `delete`, `saveTags`. Columns and tags can be given by name.

```bash
curl -X POST https://YOUR-APP.vercel.app/api/action \
  -H "Authorization: Bearer $API_KEY" -H "content-type: application/json" \
  -d '{"type":"create","title":"Buzzing exit sign SFX","column":"todo","typeId":"Audio","levelId":"Exit 8"}'
```

## Where things live

- `lib/board.ts`: all card logic (actions, split/merge, reports)
- `lib/store.ts`: Redis on Vercel, JSON file locally
- `app/api/mcp/[key]/route.ts`: the Claude connector
- `components/`: the board UI
- `app/globals.css`: both themes (all colours are CSS variables at the top)
- `lib/defaults.ts`: starting tags
