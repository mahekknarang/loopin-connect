# LoopIn: Connect

LoopIn: Connect is a proof of concept for the larger LoopIn vision: a verified student-identity network that helps students make warm introductions. Supabase Postgres is its single source of truth: every profile, request, accepted connection, and graph read is stored or queried there.

Login sessions are stored as hashed tokens in Supabase, so members stay signed in when they close and reopen the browser. Logging out revokes the saved session.

## Run locally

```bash
npm install
cp .env.example .env
npm start
```

1. Create a Supabase project.
2. Run [supabase/schema.sql](/Users/mahek/Documents/ChatGPT/LoopIn/supabase/schema.sql) in its SQL Editor.
3. Copy your project URL and **server-only secret key** into `.env`. Legacy projects may use `SUPABASE_SERVICE_ROLE_KEY` instead.
4. Open `http://localhost:3000`.

The secret key stays on the Express server and is never sent to the browser. Supabase recommends using secret keys only in backend code. [Supabase API-key guidance](https://supabase.com/docs/guides/getting-started/api-keys)

## The data-structures core

`graph.js` contains the whole network implementation:

- `Map` provides O(1) user lookup.
- An adjacency list stores verified (accepted) connections only.
- Breadth-first search uses a queue plus a `previous` map, returning the complete shortest introduction path.
- A second BFS pass finds connected components for the visible community circles.

The first Supabase project starts with an empty network. Create two accounts to test the request flow; after an acceptance, Supabase stores the new edge and it becomes immediately available to BFS. There is no SQLite database, local JSON store, or seeded in-memory user data.
