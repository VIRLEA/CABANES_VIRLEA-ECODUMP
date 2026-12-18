# EcoDump: Waste Management and Collection Scheduling System

Node.js + Express + MySQL web application (final output for DBSYS).

## 1\. Requirements

* Node.js 18 or newer (https://nodejs.org)
* MySQL 8 or MariaDB (XAMPP / MySQL Workbench / MySQL Server all work)

## 2\. Run it

1. Start MySQL (XAMPP: click **Start** beside MySQL).
2. In this folder, copy `.env.example` to `.env`. Edit `DB\_USER` / `DB\_PASSWORD` if yours are not `root` / empty.
3. Open a terminal in this folder and run:

```
   npm install
   npm run setup     # creates the "ecodump" database, tables and demo data (drops any old copy)
   npm start
   ```

4. Open http://localhost:3000

`schema.sql` alone also works if you prefer to import it in phpMyAdmin/Workbench. `npm run setup` additionally adds the demo accounts.

## 3\. Demo accounts (password for all: `Eco12345`)

|Role|Email|
|-|-|
|Admin|admin@ecodump.ph|
|Driver|driver1@ecodump.ph (has 2 approved pickups), driver2@ecodump.ph|
|Resident|resident1@ecodump.ph, resident2@ecodump.ph|

You can also register new Resident/Driver accounts at `/register.html`. Admin accounts are seeded only.

## 4\. Requirement checklist

|Requirement|Where to find it|Source code|
|-|-|-|
|Registration|`register.html`|`POST /api/register` in `server.js`|
|Login|`index.html`|`POST /api/login` (bcrypt + session)|
|1 Data Entry|Resident > **Request a Pickup** form (INSERT into PICKUP\_REQUEST)|`POST /api/requests`|
|Display|Resident/Driver/Admin request tables and Hub Directory with live capacity (6-table JOIN)|`GET /api/requests`, `GET /api/hubs`|
|1 Update|Resident > My Requests > **Edit** (own Pending only)|`PUT /api/requests/:id`|
|1 Delete|Resident > My Requests > **Delete** (own Pending only)|`DELETE /api/requests/:id`|
|1 Transaction (2 actors)|**Driver** completes pickup, **Resident** receives status + digital proof|`POST /api/driver/complete`|


## 5\. Files

```
schema.sql      all 8 tables, PK/FK, CHECK rules from the Data Dictionary, sample hubs and categories
setup.js        runs schema.sql and inserts demo users + sample requests
db.js           MySQL connection pool
server.js       REST API (auth, CRUD, transactions)
public/         index.html (login), register.html, dashboard.html (role-based), app.js, style.css
```

