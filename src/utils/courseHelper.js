const { pool } = require('../config/database');

/**
 * Fetch active top-level courses (parent_id IS NULL) and attach their active sub_courses.
 * @param {Object} options
 * @param {string} [options.type] - Optional course_type filter ('general' | 'entrance')
 * @param {string} [options.orderDirection] - 'ASC' or 'DESC' for top-level courses
 * @param {string} [options.fields] - SQL column list to select
 * @returns {Promise<Array>}
 */
const fetchCoursesWithSubCourses = async ({
  type,
  orderDirection = 'ASC',
  fields = 'id, course_name, slug, course_type, is_active, parent_id',
} = {}) => {
  const safeDirection = orderDirection === 'DESC' ? 'DESC' : 'ASC';

  let query = `
    SELECT ${fields}
    FROM courses
    WHERE is_active = 1
      AND parent_id IS NULL
  `;
  const params = [];

  if (type) {
    query += ` AND course_type = ?`;
    params.push(type);
  }

  query += ` ORDER BY id ${safeDirection}`;

  const [topLevelCourses] = await pool.query(query, params);

  if (topLevelCourses.length === 0) {
    return [];
  }

  const parentIds = topLevelCourses.map((course) => course.id);
  const [subCourses] = await pool.query(
    `
    SELECT ${fields}
    FROM courses
    WHERE is_active = 1
      AND parent_id IN (?)
    ORDER BY id ASC
    `,
    [parentIds]
  );

  const childrenByParent = new Map();
  for (const subCourse of subCourses) {
    if (!childrenByParent.has(subCourse.parent_id)) {
      childrenByParent.set(subCourse.parent_id, []);
    }
    childrenByParent.get(subCourse.parent_id).push(subCourse);
  }

  return topLevelCourses.map((course) => ({
    ...course,
    sub_courses: childrenByParent.get(course.id) || [],
  }));
};

module.exports = {
  fetchCoursesWithSubCourses,
};
