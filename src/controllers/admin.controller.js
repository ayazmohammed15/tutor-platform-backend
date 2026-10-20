const crypto = require("crypto");
const { pool } = require('../config/database');
const { sendEmail } = require("../services/emailService");

const sendTutorInvite = async (req, res) => {
  try {
    const { full_name, email, description } = req.body;
    console.log("Request body:", req.body);
    console.log("Email value:", email);


    // 1️⃣ Check if already user exists
    const [existingUser] = await pool.query(
      "SELECT id FROM users WHERE email = ?",
      [email]
    );

    if (existingUser.length > 0) {
      return res.status(400).json({
        message: "User already registered"
      });
    }

    // 2️⃣ Generate secure token
    const token = crypto.randomBytes(32).toString("hex");

    const tokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // 3️⃣ Insert into tutor_invites
    await pool.query(
      `INSERT INTO tutor_invites 
      (full_name, email, description, token, token_expiry, created_by)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [
        full_name,
        email,
        description,
        token,
        tokenExpiry,
        req.user.id
      ]
    );

    // 4️⃣ Create Registration Link
    const registrationLink = `${process.env.FRONTEND_URL}/tutor-register?token=${token}`;
    console.log("Email value:", email);
    console.log("Registration Link:", registrationLink);
    // 5️⃣ Send Email
    sendEmail(
      email,
      "Tutor Registration Invite",
      `
        <h3>Hello ${full_name},</h3>
        <p>You have been invited to register as a tutor.</p>
        <a href="${registrationLink}">${registrationLink}</a>
        <p>This link expires in 24 hours.</p>
      `
    )
      .then(() => console.log("Tutor invite email queued"))
      .catch(emailError => console.error("Non-fatal: Failed to send tutor invite email:", emailError));


    res.status(200).json({
      message: "Registration link sent successfully"
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Server error"
    });
  }
};

// exports.getPendingTutors = async (req, res) => {
//   try {
//     const [rows] = await pool.query(
//       "SELECT * FROM users WHERE role = 'tutor' AND is_verified = 0"
//     );

//     res.json({
//       success: true,
//       tutors: rows
//     });
//   } catch (error) {
//     console.error(error);
//     res.status(500).json({
//       success: false,
//       message: "Server error"
//     });
//   }
// };

const getStudents = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        id,
        first_name,
        last_name,
        email,
        phone,
        is_verified,
        is_active,
        created_at
      FROM users
      WHERE role = 'student'
      ORDER BY created_at DESC
    `);

    res.json({
      success: true,
      students: rows
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch students"
    });
  }
};

const getCourses = async (req, res) => {
  try {

    const { type } = req.query;

    console.log("REQ QUERY:", req.query);
    console.log("TYPE:", type);

    let query = `
      SELECT *
      FROM courses
      WHERE is_active = 1
    `;

    const params = [];

    if (type) {
      query += ` AND course_type = ?`;
      params.push(type);
    }

    query += ` ORDER BY id DESC`;

    const [courses] = await pool.query(query, params);

    res.json(courses);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Failed to fetch courses"
    });
  }
};

const createCourse = async (req, res) => {
  try {

    const { course_name, course_type } = req.body;

    const slug = course_name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-");

    await pool.query(
      `
      INSERT INTO courses
      (course_name, slug, course_type)
      VALUES (?, ?, ?)
      `,
      [course_name, slug, course_type]
    );

    res.status(201).json({
      success: true,
      message: "Course created successfully"
    });

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Failed to create course"
    });
  }
};

const updateCourse = async (req, res) => {

  try {

    const { id } = req.params;

    const {
      course_name,
      course_type

    } = req.body;

    const slug = course_name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-");

    await pool.query(
      `
      UPDATE courses
      SET course_name=?,
          slug=?,
          course_type=?
      WHERE id=?
      `,
      [course_name, slug, course_type, id]
    );

    res.json({
      success: true,
      message: "Course updated successfully"
    });

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Failed to update course"
    });
  }
};

const getSubjects = async (req, res) => {
  try {

    const [subjects] = await pool.query(`
      SELECT *
      FROM subjects
      WHERE is_active = 1
      ORDER BY subject_name ASC
    `);

    res.json(subjects);

  } catch (error) {

    res.status(500).json({
      message: error.message
    });

  }
};


const createSubject = async (req, res) => {
  try {
    const { subject_name } = req.body;

    if (typeof subject_name !== "string" || !subject_name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Subject name is required"
      });
    }

    const normalizedName = subject_name.trim().replace(/\s+/g, " ");
    const slug = normalizedName
      .toLowerCase()
      .replace(/\s+/g, "-");

    // Reject an existing subject instead of creating a duplicate.
    const [existingSubjects] = await pool.query(
      `SELECT id, subject_name
       FROM subjects
       WHERE LOWER(TRIM(subject_name)) = LOWER(?)
          OR slug = ?
       LIMIT 1`,
      [normalizedName, slug]
    );

    if (existingSubjects.length > 0) {
      return res.status(409).json({
        success: false,
        message: `"${existingSubjects[0].subject_name}" already exists. Select the existing subject and map it to the course.`
      });
    }

    await pool.query(
      `INSERT INTO subjects (subject_name, slug)
       VALUES (?, ?)`,
      [normalizedName, slug]
    );

    return res.status(201).json({
      success: true,
      message: "Subject created successfully"
    });

  } catch (error) {
    console.error("Error creating subject:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create subject"
    });
  }
};


const getCourseSubjects = async (req, res) => {

  try {

    const { courseId } = req.query;

    if (courseId) {
      const [rows] = await pool.query(
        `
        SELECT subject_id
        FROM course_subjects
        WHERE course_id = ?
        `,
        [courseId]
      );

      return res.json(
        rows.map(row => row.subject_id)
      );
    }

    const [rows] = await pool.query(
      `
      SELECT
        cs.course_id,
        c.course_name,
        c.slug AS course_slug,
        c.course_type,
        cs.subject_id,
        s.subject_name,
        s.slug AS subject_slug
      FROM course_subjects cs
      JOIN courses c ON c.id = cs.course_id
      JOIN subjects s ON s.id = cs.subject_id
      WHERE c.is_active = 1
        AND s.is_active = 1
      ORDER BY c.course_name ASC, s.subject_name ASC
      `
    );

    res.json(rows);

  } catch (error) {

    res.status(500).json({
      message: error.message
    });

  }
};


const saveCourseSubjects = async (req, res) => {
  let connection;

  try {
    const { courseId, subjectIds } = req.body;

    const parsedCourseId = Number(courseId);

    if (!Number.isInteger(parsedCourseId) || parsedCourseId <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid courseId is required",
      });
    }

    if (!Array.isArray(subjectIds)) {
      return res.status(400).json({
        success: false,
        message: "subjectIds must be an array",
      });
    }

    // Reject invalid IDs instead of silently ignoring them.
    const parsedSubjectIds = subjectIds.map(Number);

    if (
      parsedSubjectIds.some(
        (id) => !Number.isInteger(id) || id <= 0
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "All subject IDs must be valid positive integers",
      });
    }

    // Reject duplicate IDs in the submitted request.
    if (new Set(parsedSubjectIds).size !== parsedSubjectIds.length) {
      return res.status(409).json({
        success: false,
        message: "Duplicate subject IDs are not allowed",
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [courses] = await connection.query(
      `SELECT id FROM courses WHERE id = ? AND is_active = 1`,
      [parsedCourseId]
    );

    if (courses.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Active course not found",
      });
    }

    if (parsedSubjectIds.length > 0) {
      const placeholders = parsedSubjectIds.map(() => "?").join(",");

      const [subjects] = await connection.query(
        `SELECT id
         FROM subjects
         WHERE is_active = 1 AND id IN (${placeholders})`,
        parsedSubjectIds
      );

      if (subjects.length !== parsedSubjectIds.length) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "One or more subjects do not exist or are inactive",
        });
      }
    }

    // Keep existing behavior: replace this course's complete mapping list.
    await connection.query(
      `DELETE FROM course_subjects WHERE course_id = ?`,
      [parsedCourseId]
    );

    for (const subjectId of parsedSubjectIds) {
      await connection.query(
        `INSERT INTO course_subjects (course_id, subject_id)
         VALUES (?, ?)`,
        [parsedCourseId, subjectId]
      );
    }

    await connection.commit();

    return res.json({
      success: true,
      message: "Course subjects saved successfully",
      courseId: parsedCourseId,
      subjectIds: parsedSubjectIds,
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Error saving course subjects:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to save course subjects",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};


const getAdminBookings = async (req, res) => {
  try {
    const [bookings] = await pool.query(`
      SELECT 
        s.id,
        s.session_request_id,
        s.student_id,
        s.tutor_id,
        s.subject_id,
        s.scheduled_date,
        s.scheduled_time,
        s.duration_minutes,
        s.status,
        s.notes,
        s.created_at,
        s.updated_at,
        st.first_name AS student_first_name,
        st.last_name AS student_last_name,
        st.email AS student_email,
        st.phone AS student_phone,
        t.first_name AS tutor_first_name,
        t.last_name AS tutor_last_name,
        t.email AS tutor_email,
        t.phone AS tutor_phone,
        sub.subject_name
      FROM sessions s
      JOIN users st ON s.student_id = st.id
      JOIN users t ON s.tutor_id = t.id
      LEFT JOIN subjects sub ON s.subject_id = sub.id
      ORDER BY s.scheduled_date DESC, s.scheduled_time DESC
    `);

    res.json({
      success: true,
      count: bookings.length,
      bookings
    });
  } catch (error) {
    console.error('Error fetching admin bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings'
    });
  }
};

const getAdminPayments = async (req, res) => {
  try {
    const [payments] = await pool.query(`
      SELECT 
        p.id,
        p.session_id,
        p.student_id,
        p.amount,
        p.currency,
        p.status,
        p.razorpay_order_id,
        p.razorpay_payment_id,
        p.razorpay_signature,
        p.payment_method,
        p.created_at,
        p.updated_at,
        s.tutor_id,
        s.scheduled_date,
        s.scheduled_time,
        s.duration_minutes,
        s.status AS session_status,
        st.first_name AS student_first_name,
        st.last_name AS student_last_name,
        st.email AS student_email,
        st.phone AS student_phone,
        t.first_name AS tutor_first_name,
        t.last_name AS tutor_last_name,
        t.email AS tutor_email,
        t.phone AS tutor_phone,
        sub.subject_name
      FROM payments p
      JOIN sessions s ON p.session_id = s.id
      JOIN users st ON p.student_id = st.id
      JOIN users t ON s.tutor_id = t.id
      LEFT JOIN subjects sub ON s.subject_id = sub.id
      ORDER BY p.updated_at DESC, p.created_at DESC
    `);

    res.json({
      success: true,
      count: payments.length,
      payments
    });
  } catch (error) {
    console.error('Error fetching admin payments:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payments'
    });
  }
};

module.exports = {
  getStudents,
  sendTutorInvite,
  getCourses,
  createCourse,
  updateCourse,
  getSubjects,
  createSubject,
  getCourseSubjects,
  saveCourseSubjects,
  getAdminBookings,
  getAdminPayments
};
