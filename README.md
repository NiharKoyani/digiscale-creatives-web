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
