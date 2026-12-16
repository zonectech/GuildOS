# Run the Kintriva demo locally

From the **project root**, use two terminals:

1. `npm run dev:test` — starts an isolated database, test API on http://localhost:3004 and test website on http://localhost:3005. Leave this running.
2. `npm run demo` — creates or resets the demo accounts and events. The shared demo password is printed at the end and saved privately in `backend/.testdb/demo-password.txt`.

Open **http://localhost:3005**. The regular website on port 3003 uses the regular API; it will not show this test database.

Sign in with `demo-student@example.com` or `demo-organizer@example.com` and the password printed by the demo command. Reviewer, helper, second-student, admin and unverified accounts are also printed.
The same details are saved in `backend/.testdb/demo-credentials.txt`, alongside the generated password file. Both files are local and Git-ignored.

If you run commands **inside `backend`**, `npm run dev:test` starts only the database and test API. Start the test website from the project root with `npm run dev:web2:test`. Run `npm run demo` in a second terminal.

`npm run demo -- remove` removes only the known demo fixtures from the isolated database. Running `npm run demo` resets those fixtures; other local test accounts are retained. Database files and the generated password persist between restarts and are ignored by Git.

The test setup uses separate ports and a separate Next.js output folder, so your regular app may remain running. If a test port is occupied, the command reports it before starting another database. Close the previous test terminal, then restart. `TEST_API_PORT` and `TEST_WEB_PORT` can override the defaults; use the same values for both terminals.

Live email, payment, cloud storage and AI credentials are disabled in this mode. MongoDB is started automatically; on the first run, mongodb-memory-server may need to download its MongoDB executable.
