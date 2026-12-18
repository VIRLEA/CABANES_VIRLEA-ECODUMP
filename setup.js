// One-time setup: creates the database from schema.sql, then inserts demo accounts and sample requests.
// Run with:  npm run setup      (WARNING: it drops and recreates the "ecodump" database)
require('dotenv').config();
const fs = require('fs');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

(async () => {
  const c = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true
  });
  await c.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));   // creates DB + tables + reference data
  await c.query('USE ecodump');

  // Demo accounts (password for all of them: Eco12345)
  const pw = await bcrypt.hash('Eco12345', 10);
  const users = [
    ['Dumbledore',   'Admin',   'admin@ecodump.ph',    '0917-000-0001', 'Mandaue City Hall, Cebu',     'Admin'],
    ['Flitwick','Driver',  'driver1@ecodump.ph',  '0917-000-0002', 'Basak, Mandaue City',         'Driver'],
    ['Johnwick',  'Driver',  'driver2@ecodump.ph',  '0917-000-0003', 'Pajo, Lapu-Lapu City',        'Driver'],
    ['Severus',  'Resident','resident1@ecodump.ph','0917-000-0004', 'Looc, Mandaue City',          'Resident'],
    ['Mai',  'Resident','resident2@ecodump.ph','0917-000-0005', 'Tabok, Mandaue City',         'Resident']
  ];
  for (const u of users) {
    await c.query(
      `INSERT INTO USER (USER_FNAME,USER_LNAME,USER_EMAIL,USER_PHONE,USER_ADDRESS,USER_ROLE,USER_PASSWORD)
       VALUES (?,?,?,?,?,?,?)`, [u[0], u[1], u[2], u[3], u[4], u[5], pw]);
  }
  // IDs: 100001 admin, 100002-3 drivers, 100004-5 residents; categories 101-104; hubs 1001-1004
  await c.query(`INSERT INTO PICKUP_REQUEST (USER_ID,CAT_ID,HUB_ID,PICKUP_ADDRESS,PREFERRED_DATE,TIME_SLOT,EST_WEIGHT_KG,REQ_STATUS) VALUES
    (100004,101,NULL,'Looc, Mandaue City',   CURDATE() + INTERVAL 2 DAY,'Morning',  25.00,'Pending'),
    (100005,103,NULL,'Tabok, Mandaue City',  CURDATE() + INTERVAL 3 DAY,'Afternoon',80.00,'Pending'),
    (100004,102,1001,'Looc, Mandaue City',   CURDATE() + INTERVAL 1 DAY,'Morning',  15.50,'Approved'),
    (100005,101,1003,'Tabok, Mandaue City',  CURDATE() + INTERVAL 1 DAY,'Afternoon',40.00,'Approved')`);
  await c.query(`INSERT INTO COLLECTION_ROUTE (DRIVER_ID,ROUTE_DATE,VEHICLE_PLATE,ROUTE_STATUS) VALUES
    (100002, CURDATE() + INTERVAL 1 DAY, 'ECO-1001', 'Scheduled')`);
  await c.query(`INSERT INTO ROUTE_ASSIGNMENT (ROUTE_ID,REQ_ID,STOP_SEQUENCE) VALUES
    (100001,100003,1),(100001,100004,2)`);

  console.log('EcoDump database is ready.\nDemo logins (password: Eco12345):');
  users.forEach(u => console.log(`  ${u[5].padEnd(9)} ${u[2]}`));
  await c.end();
})().catch(e => { console.error('Setup failed:', e.message); process.exit(1); });
