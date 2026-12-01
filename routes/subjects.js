const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/requireAuth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        s.*,
        (SELECT COUNT(*)::int FROM absences a WHERE a.subject_id = s.id) AS absences_count,
        (SELECT COUNT(*)::int FROM grades g WHERE g.subject_id = s.id AND g.entry_type = 'grade') AS grades_count,
        (SELECT COUNT(*)::int FROM grades g WHERE g.subject_id = s.id AND g.entry_type = 'activity') AS activity_count,
        (SELECT COUNT(*)::int FROM assessments t WHERE t.subject_id = s.id AND t.is_completed = FALSE) AS pending_assessments_count
      FROM subjects s
      WHERE s.user_id = $1
      ORDER BY s.created_at DESC, s.id DESC`,
      [req.session.userId]
    );

    res.json({ subjects: result.rows });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się pobrać przedmiotów' });
  }
});

router.post('/', async (req, res) => {
  const { name, course_type, completion_type, lecturer_name, office_hours, max_absences, notes } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ message: 'Nazwa przedmiotu jest wymagana' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO subjects (
        user_id, name, course_type, completion_type,
        lecturer_name, office_hours, max_absences, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *, 0 AS absences_count, 0 AS grades_count, 0 AS activity_count, 0 AS pending_assessments_count`,
      [
        req.session.userId,
        name.trim(),
        (course_type || 'Wykład').trim(),
        (completion_type || 'Egzamin w sesji').trim(),
        (lecturer_name || '').trim(),
        (office_hours || '').trim(),
        Number(max_absences) || 0,
        (notes || '').trim(),
      ]
    );

    res.status(201).json({ subject: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się dodać przedmiotu' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        row_to_json(s.*) AS subject,
        COALESCE(
          (SELECT json_agg(a.* ORDER BY a.is_completed ASC, a.due_date ASC NULLS LAST, a.id DESC)
           FROM assessments a WHERE a.subject_id = s.id),
          '[]'::json
        ) AS assessments,
        COALESCE(
          (SELECT json_agg(g.* ORDER BY g.created_at DESC, g.id DESC)
           FROM grades g WHERE g.subject_id = s.id),
          '[]'::json
        ) AS grades,
        COALESCE(
          (SELECT json_agg(ab.* ORDER BY ab.absence_date DESC, ab.id DESC)
           FROM absences ab WHERE ab.subject_id = s.id),
          '[]'::json
        ) AS absences
      FROM subjects s
      WHERE s.id = $1 AND s.user_id = $2`,
      [req.params.id, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: 'Błąd pobierania szczegółów przedmiotu' });
  }
});

router.patch('/:id', async (req, res) => {
  const { name, course_type, completion_type, lecturer_name, office_hours, max_absences, notes } = req.body;

  if (name !== undefined && !String(name).trim()) {
    return res.status(400).json({ message: 'Nazwa przedmiotu jest wymagana' });
  }

  try {
    const result = await pool.query(
      `UPDATE subjects
       SET
         name = COALESCE($1, name),
         course_type = COALESCE($2, course_type),
         completion_type = COALESCE($3, completion_type),
         lecturer_name = COALESCE($4, lecturer_name),
         office_hours = COALESCE($5, office_hours),
         max_absences = COALESCE($6, max_absences),
         notes = COALESCE($7, notes)
       WHERE id = $8 AND user_id = $9
       RETURNING *`,
      [
        name !== undefined ? String(name).trim() : null,
        course_type !== undefined ? String(course_type).trim() : null,
        completion_type !== undefined ? String(completion_type).trim() : null,
        lecturer_name !== undefined ? String(lecturer_name).trim() : null,
        office_hours !== undefined ? String(office_hours).trim() : null,
        max_absences !== undefined ? Number(max_absences) || 0 : null,
        notes !== undefined ? String(notes) : null,
        req.params.id,
        req.session.userId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.json({ subject: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się zapisać zmian' });
  }
});

// 5. Usunięcie przedmiotu
router.delete('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM subjects WHERE id = $1 AND user_id = $2 RETURNING id',
      [req.params.id, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się usunąć przedmiotu' });
  }
});

router.post('/:id/assessments', async (req, res) => {
  const { title, kind, due_date, details_note, is_completed } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ message: 'Podaj nazwę zaliczenia lub egzaminu' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO assessments (subject_id, title, kind, due_date, details_note, is_completed)
       SELECT s.id, $1, $2, $3, $4, $5
       FROM subjects s
       WHERE s.id = $6 AND s.user_id = $7
       RETURNING *`,
      [
        title.trim(),
        (kind || 'Kolokwium').trim(),
        due_date || null,
        (details_note || '').trim(),
        Boolean(is_completed),
        req.params.id,
        req.session.userId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.status(201).json({ assessment: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się dodać zaliczenia' });
  }
});

router.patch('/assessments/:assessmentId', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE assessments a
       SET is_completed = COALESCE($1, a.is_completed),
           details_note = COALESCE($2, a.details_note)
       FROM subjects s
       WHERE a.subject_id = s.id AND a.id = $3 AND s.user_id = $4
       RETURNING a.*`,
      [
        req.body.is_completed !== undefined ? Boolean(req.body.is_completed) : null,
        req.body.details_note !== undefined ? String(req.body.details_note) : null,
        req.params.assessmentId,
        req.session.userId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono zaliczenia' });
    }

    res.json({ assessment: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się zaktualizować zaliczenia' });
  }
});

router.delete('/assessments/:assessmentId', async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM assessments a
       USING subjects s
       WHERE a.subject_id = s.id AND a.id = $1 AND s.user_id = $2
       RETURNING a.id`,
      [req.params.assessmentId, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono zaliczenia' });
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się usunąć zaliczenia' });
  }
});

router.post('/:id/grades', async (req, res) => {
  const { entry_type, value, weight, note } = req.body;

  if (!value || !String(value).trim()) {
    return res.status(400).json({ message: 'Podaj ocenę lub aktywność' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO grades (subject_id, entry_type, value, weight, note)
       SELECT s.id, $1, $2, $3, $4
       FROM subjects s
       WHERE s.id = $5 AND s.user_id = $6
       RETURNING *`,
      [
        entry_type === 'activity' ? 'activity' : 'grade',
        String(value).trim(),
        weight !== undefined && weight !== '' ? Number(weight) : null,
        (note || '').trim(),
        req.params.id,
        req.session.userId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.status(201).json({ grade: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się zapisać wpisu' });
  }
});

router.delete('/grades/:gradeId', async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM grades g
       USING subjects s
       WHERE g.subject_id = s.id AND g.id = $1 AND s.user_id = $2
       RETURNING g.id`,
      [req.params.gradeId, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono wpisu' });
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się usunąć wpisu' });
  }
});

router.post('/:id/absences', async (req, res) => {
  const { absence_date, note } = req.body;

  if (!absence_date) {
    return res.status(400).json({ message: 'Wybierz datę nieobecności' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO absences (subject_id, absence_date, note)
       SELECT s.id, $1, $2
       FROM subjects s
       WHERE s.id = $3 AND s.user_id = $4
       RETURNING *`,
      [absence_date, (note || '').trim(), req.params.id, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono przedmiotu' });
    }

    res.status(201).json({ absence: result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się dodać nieobecności' });
  }
});

router.delete('/absences/:absenceId', async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM absences a
       USING subjects s
       WHERE a.subject_id = s.id AND a.id = $1 AND s.user_id = $2
       RETURNING a.id`,
      [req.params.absenceId, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Nie znaleziono nieobecności' });
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: 'Nie udało się usunąć nieobecności' });
  }
});

module.exports = router;