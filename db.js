// Shared MySQL connection pool (mysql2 / promise API)
require('dotenv').config();
const mysql = require('mysql2/promise');

module.exports = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'ecodump',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true            // return DATE/DATETIME as plain strings
});
