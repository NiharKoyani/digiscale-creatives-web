# DigiScale Creatives

A multi-page React site with Motion animations and a Node/Express certificate verification and admin system.

## Local setup

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` in the project root. Set a strong `ADMIN_PASSWORD` and a long random `JWT_SECRET`. For example, generate the JWT secret with `openssl rand -hex 32` and paste its output after `JWT_SECRET=`.
4. Run `npm run dev` for the Vite site and API. Open the local URL shown by Vite.
5. Open `/admin/login` and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
6. If you lose the admin password, run `npm run reset-admin` in an interactive terminal. It updates the admin password without removing certificate records.
7. Run `npm run build` to create the production frontend. Run `npm start` to serve the built site and API.

The first configured admin account is created on server startup. Existing admin passwords are not overwritten. If the server was already running when `.env` was created, stop it and run `npm run dev` again. Certificate records use SQLite in `server/digiscale.sqlite`, with uploads in `server/uploads`.

## Certificate IDs

IDs are generated from `DSINT` for interns or `DSEMP` for employees, the first and last name initials, issue date in `DDMMYYYY`, then a four-digit sequence. The sequence starts at `0001` for each type, initials, and issue date. Photo filenames use the generated ID plus the original image extension. Certificate PDFs use `<ID>.pdf`.

Public routes include `/`, `/about`, `/services`, `/work`, `/contact`, `/verification`, and `/verification/:certificateId`. Admin routes include `/admin/login` and `/admin`.

Before deployment, configure HTTPS, set a private production database and persistent upload storage, and use strong environment secrets. The sample admin values are placeholders only.

## Cloudflare deployment

The Cloudflare Worker API uses D1 for records and R2 for uploaded certificate files. These resources are separate from the local Express/SQLite setup.

1. Log in with `npx wrangler login`. Create a Cloudflare D1 database named `digiscale-certs` with `npx wrangler d1 create digiscale-certs`. Copy its returned database ID into `wrangler.jsonc`, replacing the all-zero placeholder.
2. Create the R2 bucket with `npx wrangler r2 bucket create digiscale-certificate-files`.
3. Apply the schema with `npx wrangler d1 migrations apply digiscale-certs --remote`.
4. Add the admin secrets with `npx wrangler secret put ADMIN_EMAIL`, `npx wrangler secret put ADMIN_PASSWORD`, and `npx wrangler secret put JWT_SECRET`. Enter each value only when Wrangler prompts for it. Do not commit secrets.
5. Deploy the site and API with `npm run cf:deploy`. Wrangler will show the deployed `workers.dev` URL.

For local Worker development, copy `.dev.vars.example` to `.dev.vars`, enter development-only secret values, apply the schema locally with `npx wrangler d1 migrations apply digiscale-certs --local`, then run `npx wrangler dev`. D1 and R2 use local development bindings. The existing `.env`, Express API, and SQLite database continue to be for the local Node version.
