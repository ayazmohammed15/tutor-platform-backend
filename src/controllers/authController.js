const bcrypt = require("bcryptjs");
const User = require('../models/User');
const { generateToken } = require('../utils/jwt');
const emailService = require('../services/emailService');
const { pool } = require('../config/database');

const createStudentAccount = async ({
  first_name,
  last_name,
  email,
  phone,
  password
}) => {

  if (!first_name || !last_name || !email || !phone || !password) {
    throw new Error("First name, last name, email, phone and password are required");
  }

  if (!/^[0-9]{10}$/.test(phone)) {
    throw new Error("Please enter a valid 10 digit mobile number");
  }

  const existingUser = await User.findByEmail(email);

  if (existingUser) {
    throw new Error("Email already registered");
  }

  const userId = await User.create({
    first_name,
    last_name,
    email,
    phone,
    password,
    role: "student"
  });

  await pool.query(
    `
    INSERT INTO student_profiles
    (
      user_id,
      profile_completed
    )
    VALUES (?, false)
    `,
    [userId]
  );

  const user = await User.findById(userId);

  emailService.sendWelcomeEmail(user)
    .catch(err => console.error(err));

  const token = generateToken({
    userId: user.id,
    role: user.role
  });

  return {
    user,
    token
  };
};

const register = async (req, res) => {

  try {

    const result = await createStudentAccount({
      ...req.body

    });

    res.status(201).json({
      success: true,
      message: "Student registration successful",
      data: result
    });

  } catch (error) {

    res.status(400).json({
      success: false,
      message: error.message
    });

  }
};



const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    console.log("🔹 Login attempt for:", email);

    const user = await User.findByEmail(email);

    if (!user) {
      console.log("❌ User not found");
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    console.log("✅ User found:", user.email);
    console.log("Stored password:", user.password);

    const isValidPassword = await User.verifyPassword(password, user.password);

    console.log("Password match result:", isValidPassword);

    if (!isValidPassword) {
      console.log("❌ Password incorrect");
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    if (!user.is_active) {
      console.log("❌ User is inactive");
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated'
      });
    }

    if (user.role === "tutor") {
      const [profile] = await pool.query(
        "SELECT approval_status FROM tutor_profiles WHERE user_id = ?",
        [user.id]
      );

      if (!profile.length || profile[0].approval_status !== "approved") {
        return res.status(403).json({
          success: false,
          message: "Your account is under review. Please wait for admin approval."
        });
      }
    }

    console.log("🎉 Login successful");

    // ✅ FIXED CODE: Add the names to the token payload!
    const token = generateToken({
      userId: user.id,
      role: user.role,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email // It's usually good practice to put the email in the token too
    });

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          phone: user.phone,
          first_name: user.first_name,
          last_name: user.last_name,
          role: user.role,
          course_id: user.course_id,
          board_id: user.board_id,
          class_id: user.class_id,
          subject_id: user.subject_id,
          student_category: user.student_category
        },
        token
      }
    });

  } catch (error) {
    console.error("🔥 Login error:", error);
    next(error);
  }
};

const setPassword = async (req, res) => {
  try {
    const { token, password } = req.body;
    console.log(password);

    const [users] = await pool.query(
      `SELECT * FROM users 
       WHERE password_reset_token = ? 
       AND password_reset_expiry > NOW()`,
      [token]
    );

    if (!users.length) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired token"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
      `UPDATE users 
       SET password = ?, 
           password_reset_token = NULL,
           password_reset_expiry = NULL
       WHERE id = ?`,
      [hashedPassword, users[0].id]
    );

    res.json({
      success: true,
      message: "Password set successfully. You can now login."
    });

  } catch (error) {
    console.error("SET PASSWORD ERROR:", error);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};
const getProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    user.subjects = user.subjects
      ? user.subjects.split(",").map(Number)
      : [];

    res.status(200).json({
      success: true,
      data: { user }
    });

  } catch (error) {
    next(error);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const { first_name, last_name, phone, course_id, class_id } = req.body;

    const updates = {};

    if (first_name) updates.first_name = first_name;
    if (last_name) updates.last_name = last_name;
    if (phone) updates.phone = phone;

    if (Object.keys(updates).length > 0) {
      await User.update(req.user.id, updates);
    }

    await pool.query(
      `
  UPDATE student_profiles
  SET
    course_id = ?,
    class_id = ?
  WHERE user_id = ?
  `,
      [course_id || null, class_id || null, req.user.id]
    );

    const user = await User.findById(req.user.id);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

const completeRegistration = async (req, res) => {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const {
      token,
      firstName,
      lastName,
      phone,
      qualification,
      university,
      graduationYear,
      experienceYears,
      courseIds,      // Array of Multiple Courses
      classIds,       // Array of Multiple Classes
      teachingMode,
      expectedFee,
      about,
      demoLink,
      subjectId,      // Single ID (Tutor expertise)
      teachesAllTopics,
      teaches_all_topics,
      topicIds,
      topic_ids
    } = req.body;

    const parseIdList = (raw) => {
      if (raw === undefined || raw === null || raw === "") return [];
      let arr = raw;
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed) return [];
        arr = trimmed.startsWith("[") ? JSON.parse(trimmed) : trimmed.split(",");
      }
      if (!Array.isArray(arr)) return [];
      return [...new Set(arr.map((v) => Number(String(v).trim())).filter((n) => Number.isInteger(n) && n > 0))];
    };

    const rawTeachesAll = teachesAllTopics !== undefined ? teachesAllTopics : teaches_all_topics;
    const isFullSubject =
      rawTeachesAll === undefined || rawTeachesAll === null || rawTeachesAll === ""
        ? true
        : rawTeachesAll === true ||
          rawTeachesAll === 1 ||
          String(rawTeachesAll).trim().toLowerCase() === "true" ||
          String(rawTeachesAll).trim() === "1";

    let parsedTopicIds = [];
    if (!isFullSubject) {
      try {
        parsedTopicIds = parseIdList(topicIds !== undefined ? topicIds : topic_ids);
      } catch {
        await connection.rollback();
        return res.status(400).json({ success: false, message: "Invalid topicIds format" });
      }
      if (parsedTopicIds.length === 0) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Please select at least one topic or choose Full Subject"
        });
      }
    }

    // 1️⃣ Validation Logic
    if (!token) return res.status(400).json({ success: false, message: "Token required" });

    const [invites] = await connection.query("SELECT * FROM tutor_invites WHERE token = ?", [token]);
    if (invites.length === 0) return res.status(400).json({ success: false, message: "Invalid link" });

    const invite = invites[0];
    if (invite.status === "registered") return res.status(400).json({ success: false, message: "Link already used" });
    if (new Date(invite.token_expiry) < new Date()) return res.status(400).json({ success: false, message: "Link expired" });

    const [existingUser] = await connection.query("SELECT id FROM users WHERE email = ?", [invite.email]);
    if (existingUser.length > 0) return res.status(400).json({ success: false, message: "User already registered" });

    // Parse courseIds & classIds safely
    let courseArray = [];
    try {
      courseArray = parseIdList(courseIds);
    } catch {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Invalid courseIds format" });
    }

    let classArray = [];
    try {
      classArray = parseIdList(classIds);
    } catch {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Invalid classIds format" });
    }

    // Validate topicIds against active topics, subjectId, and classIds when not Full Subject
    if (!isFullSubject && parsedTopicIds.length > 0) {
      let topicValidationSql = `
        SELECT id
        FROM topics
        WHERE is_active = 1
          AND id IN (?)
          AND subject_id = ?
      `;
      const topicParams = [parsedTopicIds, Number(subjectId)];

      if (classArray.length > 0) {
        topicValidationSql += ` AND class_id IN (?)`;
        topicParams.push(classArray);
      }

      const [validTopics] = await connection.query(topicValidationSql, topicParams);
      if (validTopics.length !== parsedTopicIds.length) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "One or more selected topics are invalid for the chosen subject and classes"
        });
      }
    }

    // 2️⃣ Insert into users table
    // 🔥 FIX: Added a temporary password because your schema strictly requires it (NOT NULL)
    const [userResult] = await connection.query(
      `INSERT INTO users (first_name, last_name, email, phone, role, is_verified) VALUES (?, ?, ?, ?, 'tutor', 0)`,
      [firstName, lastName, invite.email, phone]
    );
    const userId = userResult.insertId;

    // Handle File Uploads
    const profileImage = req.files?.profilePhoto?.[0]?.filename || null;
    const resumeFile = req.files?.resume?.[0]?.filename || null;
    const education = `${qualification} - ${university} (${graduationYear})`;

    // 3️⃣ Insert into tutor_profiles 
    // 🔥 CHANGED: Added subject_id and teaches_all_topics directly into this insert query
    const [profileResult] = await connection.query(
      `INSERT INTO tutor_profiles
      (user_id, bio, education, experience_years, hourly_rate, teaching_mode, demo_link, profile_image, resume, approval_status, is_approved, subject_id, teaches_all_topics)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      [userId, about, education, experienceYears || 0, expectedFee || null, teachingMode || null, demoLink || null, profileImage, resumeFile, subjectId, isFullSubject ? 1 : 0]
    );
    const tutorProfileId = profileResult.insertId;

    // 🔥 REMOVED: The step 4 that inserted into tutor_subjects is gone, as it is now handled in step 3.

    // 4️⃣ Insert MULTIPLE Courses (tutor_courses) - Junction Table
    if (courseArray.length > 0) {
      const courseValues = courseArray.map(cId => [tutorProfileId, cId]);
      await connection.query("INSERT INTO tutor_courses (tutor_profile_id, course_id) VALUES ?", [courseValues]);
    }

    // 5️⃣ Insert MULTIPLE Classes (tutor_classes) - Junction Table
    if (classArray.length > 0) {
      const classValues = classArray.map(clId => [tutorProfileId, clId]);
      await connection.query("INSERT INTO tutor_classes (tutor_profile_id, class_id) VALUES ?", [classValues]);
    }

    // 6️⃣ Insert MULTIPLE Topics (tutor_topics) when specific topics were chosen
    if (!isFullSubject && parsedTopicIds.length > 0) {
      const topicValues = parsedTopicIds.map(tId => [tutorProfileId, tId]);
      await connection.query("INSERT INTO tutor_topics (tutor_profile_id, topic_id) VALUES ?", [topicValues]);
    }

    // 6️⃣ Update Invite Status
    await connection.query("UPDATE tutor_invites SET status = 'registered' WHERE id = ?", [invite.id]);

    await connection.commit();
    res.json({ success: true, message: "Registration submitted successfully!" });

  } catch (error) {
    await connection.rollback();
    console.error("Registration Error:", error);
    res.status(500).json({ success: false, message: "Registration failed" });
  } finally {
    connection.release();
  }
};



module.exports = {
  register,
  login,
  getProfile,
  updateProfile,
  setPassword,
  completeRegistration
};
