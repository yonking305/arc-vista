import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'arcvista',
  password: process.env.MYSQL_PASSWORD || 'arcvista',
  database: process.env.MYSQL_DATABASE || 'arcvista',
  connectionLimit: 10,
  waitForConnections: true,
  namedPlaceholders: true,
  dateStrings: true,
  decimalNumbers: true,
});
