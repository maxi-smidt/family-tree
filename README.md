# Family Tree

> A self-hostable web application for building and exploring your family history through an interactive visual interface.

![License](https://img.shields.io/badge/license-MIT-green.svg)

## Overview

Family Tree helps you document, organize, and visualize your family genealogy. It
runs as a self-hosted web application.

**Key Highlights:**

- Interactive visual family tree with drag-and-drop node arrangement
- Rich biographical information and life-event tracking
- Photo gallery and document store with member linking
- User accounts with an **owned + shared** access model for trees
- Admin area for managing users and instance settings
- Local accounts **and** optional OAuth/OIDC single sign-on via **Authentik**
- Multi-language support (English, German)
- Optional AI integration for document transcription

## Self-hosting

Download `compose.yml` and `.env.example` from the
[latest release](https://github.com/maxi-smidt/family-tree/releases/latest),
save the latter as `.env` and fill in the four required values at the top. They
cover the signing key, your own PostgreSQL server and the first admin account.
Everything else in the file is optional. Then:

```bash
docker compose up -d
```

Open `http://localhost:8080` (or the `UI_PORT` you configured) and sign in with
the seeded admin account.

To build the images from source instead, run `docker compose up -d --build` in
a checkout of this repo, with the same `.env`.

## Local development

You need Docker and [mise](https://mise.jdx.dev/getting-started.html), which
installs the right Node and uv versions.

```bash
git clone https://github.com/maxi-smidt/family-tree.git
cd family-tree
mise trust && mise install
mise run install   # all dev dependencies
mise run dev       # Postgres and Redis in Docker, backend and frontend on the host
```

Open `http://localhost:1420` and sign in as `admin` / `admin`. No `.env` is
needed. If you have one, the backend reads it.

| Command             | What it does                                               |
| ------------------- | ---------------------------------------------------------- |
| `mise run install`  | Install all dev dependencies                               |
| `mise run up`       | Start Postgres and Redis in Docker                         |
| `mise run down`     | Stop them, keeping the data                                |
| `mise run backend`  | Run the backend on port 8000 (starts Postgres and Redis)   |
| `mise run frontend` | Run the frontend on port 1420                              |
| `mise run dev`      | Run all of the above together                              |
| `mise run check`    | Run the frontend and backend checks that CI runs           |
| `mise run e2e`      | Run the Playwright suite against a stack built from source |

### Compose files

| File                   | Purpose                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `compose.yml`          | The app with the published images. The only file a server needs           |
| `compose.override.yml` | Picked up automatically in a checkout, builds the images from source      |
| `compose.dev.yml`      | Postgres and Redis for local development                                  |
| `compose.ci.yml`       | Throwaway Postgres and Redis for the E2E suite and the release smoke test |

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file.
