const { Pool } = require('pg');


const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});


pool.query('SELECT 1')
  .then(() => console.log('Baza danych działa'))
  .catch((err) => console.error('Błąd połączenia z bazą danych:', err.message));

module.exports = { pool };