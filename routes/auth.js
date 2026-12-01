const express = require('express');
const bcrypt = require('bcrypt');
const { pool } = require('../db/pool');

const router = express.Router();

router.post('/register', (req, res) => {
  const { username, password } = req.body;

  pool.query('SELECT id FROM users WHERE username = $1', [username], (err, result) => {
    if (err) return res.status(500).json({ message: 'Coś poszło nie tak' });
    if (result.rows.length > 0) return res.status(409).json({ message: 'Użytkownik już istnieje' });

    bcrypt.hash(password, 10, (hashErr, hash) => {
      if (hashErr) return res.status(500).json({ message: 'Coś poszło nie tak' });

      pool.query(
        'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
        [username, hash],
        (insertErr, insertRes) => {
          if (insertErr) return res.status(500).json({ message: 'Coś poszło nie tak' });

          req.session.userId = insertRes.rows[0].id;
          req.session.username = insertRes.rows[0].username;
          return res.redirect('/home.html');
        }
      );
    });
  });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body;

  pool.query('SELECT id, username, password_hash FROM users WHERE username = $1', [username], (err, result) => {
    if (err) return res.status(500).json({ message: 'Coś poszło nie tak' });

    const user = result.rows[0];
    if (!user) return res.status(401).json({ message: 'Zły login lub hasło' });

    bcrypt.compare(password, user.password_hash, (cmpErr, ok) => {
      if (cmpErr) return res.status(500).json({ message: 'Coś poszło nie tak' });
      if (!ok) return res.status(401).json({ message: 'Zły login lub hasło' });

      req.session.userId = user.id;
      req.session.username = user.username;
      return res.redirect('/home.html');
    });
  });
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

module.exports = router;