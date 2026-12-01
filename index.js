require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const authRoutes = require('./routes/auth');
const subjectsRoutes = require('./routes/subjects');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.resolve('public')));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-secret-zmien-w-env',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  })
);

app.use('/api/auth', authRoutes);
app.use('/api/subjects', subjectsRoutes);

app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.sendFile('home.html', { root: path.resolve('public') });
  }
  return res.sendFile('login.html', { root: path.resolve('public') });
});



app.listen(PORT, () => {
  console.log(`Serwer działa na http://localhost:${PORT}`);
});