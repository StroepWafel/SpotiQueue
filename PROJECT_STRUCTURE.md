# Project structure

```
server/
  index.oss.js        Production entry
  dev.oss.js          Development entry with Vite on the same port
  createOssApp.js     Express app and page routing
  db/                 PostgreSQL pool and migrations
  middleware/         Instance resolution, sessions, headers and logging
  routes/             Account, guest and admin APIs
  utils/              Queue engine, Spotify client, OAuth and helpers
  tests/              Unit and integration tests
client/               Guest queue, songs page and bigscreen
  src/demo/           Mock backend for the GitHub Pages demo
admin/                Instance admin
auth/                 Account pages and System settings
shared/               Code used by more than one app
scripts/              Build, update, backup, restore and smoke tests
docs/                 Route, API and OAuth references
```

One Node process serves everything on `PORT`. Routes are listed in [docs/API.md](docs/API.md) and pages in [docs/ACCESS_FLOWS.md](docs/ACCESS_FLOWS.md).
