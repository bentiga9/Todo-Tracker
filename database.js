const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'todo.db');

let db = null;

// Initialiser la base de données
async function initDatabase() {
  const SQL = await initSqlJs();

  // Charger la base existante ou créer une nouvelle
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // Créer les tables si elles n'existent pas
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      email TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER DEFAULT 1,
      name TEXT NOT NULL,
      description TEXT,
      color TEXT DEFAULT '#3b82f6',
      is_current INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS task_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      color TEXT DEFAULT '#10b981',
      icon TEXT DEFAULT 'circle',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      type_id INTEGER,
      title TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER DEFAULT 0,
      time_spent_minutes INTEGER DEFAULT 0,
      completed INTEGER DEFAULT 0,
      priority TEXT DEFAULT 'medium',
      reminder_date DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (type_id) REFERENCES task_types(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT DEFAULT '#6366f1',
      user_id INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS task_tags (
      task_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (task_id, tag_id),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS work_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL,
      start_time DATETIME NOT NULL,
      end_time DATETIME,
      duration_minutes INTEGER DEFAULT 0,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subtasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      completed INTEGER DEFAULT 0,
      order_index INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type_id);
    CREATE INDEX IF NOT EXISTS idx_task_types_project ON task_types(project_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_task ON work_sessions(task_id);
    CREATE INDEX IF NOT EXISTS idx_tags_user ON tags(user_id);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_subtasks_task ON subtasks(task_id);
  `);

  saveDatabase();
  return db;
}

// Sauvegarder la base de données sur le disque
function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

// Helpers pour exécuter les requêtes
function runQuery(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
}

function getLastInsertId() {
  try {
    const results = db.exec('SELECT last_insert_rowid() as id');
    if (results.length > 0 && results[0].values.length > 0) {
      return results[0].values[0][0];
    }
  } catch (e) {
    console.error('Error getting last insert id:', e);
  }
  return null;
}

function getOne(sql, params = []) {
  const results = db.exec(sql, params);
  if (results.length === 0) return null;

  const columns = results[0].columns;
  const values = results[0].values[0];

  if (!values) return null;

  const obj = {};
  columns.forEach((col, i) => {
    obj[col] = values[i];
  });
  return obj;
}

function getAll(sql, params = []) {
  const results = db.exec(sql, params);
  if (results.length === 0) return [];

  const columns = results[0].columns;
  const values = results[0].values;

  return values.map(row => {
    const obj = {};
    columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj;
  });
}

// Projets
const projectQueries = {
  getAll: () => getAll('SELECT * FROM projects ORDER BY is_current DESC, created_at DESC'),

  getById: (id) => getOne('SELECT * FROM projects WHERE id = ?', [id]),

  create: (name, description, color) => {
    runQuery('INSERT INTO projects (name, description, color) VALUES (?, ?, ?)', [name, description, color]);
    const id = getLastInsertId();
    return getOne('SELECT * FROM projects WHERE id = ?', [id]);
  },

  createWithUser: (name, description, color, userId) => {
    console.log('Creating project:', { name, description, color, userId });
    runQuery('INSERT INTO projects (name, description, color, user_id) VALUES (?, ?, ?, ?)', [name, description, color, userId]);
    const id = getLastInsertId();
    console.log('Last insert ID:', id);
    const project = getOne('SELECT * FROM projects WHERE id = ?', [id]);
    console.log('Retrieved project:', project);
    return project;
  },

  update: (name, description, color, id) => {
    runQuery('UPDATE projects SET name = ?, description = ?, color = ? WHERE id = ?', [name, description, color, id]);
    return getOne('SELECT * FROM projects WHERE id = ?', [id]);
  },

  delete: (id) => {
    runQuery('DELETE FROM projects WHERE id = ?', [id]);
  },

  setCurrentProject: (id) => {
    runQuery('UPDATE projects SET is_current = CASE WHEN id = ? THEN 1 ELSE 0 END', [id]);
  },

  getCurrentProject: () => getOne('SELECT * FROM projects WHERE is_current = 1 LIMIT 1'),

  setCurrentProjectForUser: (id, userId) => {
    // D'abord, décocher tous les projets de cet utilisateur
    runQuery('UPDATE projects SET is_current = 0 WHERE user_id = ?', [userId]);
    // Puis cocher le projet spécifié
    runQuery('UPDATE projects SET is_current = 1 WHERE id = ? AND user_id = ?', [id, userId]);
  },

  getCurrentProjectForUser: (userId) => getOne('SELECT * FROM projects WHERE is_current = 1 AND user_id = ? LIMIT 1', [userId])
};

// Types de tâches
const taskTypeQueries = {
  getAll: () => getAll('SELECT * FROM task_types ORDER BY name ASC'),

  getByProject: (projectId) => getAll('SELECT * FROM task_types WHERE project_id = ? ORDER BY name ASC', [projectId]),

  getById: (id) => getOne('SELECT * FROM task_types WHERE id = ?', [id]),

  create: (projectId, name, color, icon) => {
    runQuery('INSERT INTO task_types (project_id, name, color, icon) VALUES (?, ?, ?, ?)', [projectId, name, color, icon || 'circle']);
    const id = getLastInsertId();
    return getOne('SELECT * FROM task_types WHERE id = ?', [id]);
  },

  update: (name, color, icon, id) => {
    runQuery('UPDATE task_types SET name = ?, color = ?, icon = ? WHERE id = ?', [name, color, icon, id]);
    return getOne('SELECT * FROM task_types WHERE id = ?', [id]);
  },

  delete: (id) => {
    runQuery('DELETE FROM task_types WHERE id = ?', [id]);
  },

  createDefaultTypes: (projectId) => {
    const defaultTypes = [
      { name: 'Bug', color: '#ef4444', icon: 'bug' },
      { name: 'Feature', color: '#10b981', icon: 'star' },
      { name: 'Enhancement', color: '#3b82f6', icon: 'arrow-up' },
      { name: 'Documentation', color: '#8b5cf6', icon: 'book' }
    ];

    const createdTypes = [];
    defaultTypes.forEach(type => {
      const created = taskTypeQueries.create(projectId, type.name, type.color, type.icon);
      createdTypes.push(created);
    });

    return createdTypes;
  }
};

// Tâches
const taskQueries = {
  getAll: () => getAll('SELECT * FROM tasks ORDER BY completed ASC, created_at DESC'),

  getByProject: (projectId) => getAll('SELECT * FROM tasks WHERE project_id = ? ORDER BY completed ASC, created_at DESC', [projectId]),

  getById: (id) => getOne('SELECT * FROM tasks WHERE id = ?', [id]),

  create: (projectId, title, description, durationMinutes, priority, reminderDate, typeId) => {
    runQuery(
      'INSERT INTO tasks (project_id, title, description, duration_minutes, priority, reminder_date, type_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [projectId, title, description, durationMinutes, priority, reminderDate, typeId]
    );
    const id = getLastInsertId();
    return getOne('SELECT * FROM tasks WHERE id = ?', [id]);
  },

  update: (title, description, durationMinutes, priority, reminderDate, typeId, id) => {
    runQuery(
      'UPDATE tasks SET title = ?, description = ?, duration_minutes = ?, priority = ?, reminder_date = ?, type_id = ? WHERE id = ?',
      [title, description, durationMinutes, priority, reminderDate, typeId, id]
    );
    return getOne('SELECT * FROM tasks WHERE id = ?', [id]);
  },

  getUpcomingReminders: () => {
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // +1 heure
    return getAll(`
      SELECT * FROM tasks
      WHERE reminder_date IS NOT NULL
      AND reminder_date BETWEEN ? AND ?
      AND completed = 0
      ORDER BY reminder_date ASC
    `, [now, later]);
  },

  updateTimeSpent: (minutes, id) => {
    runQuery('UPDATE tasks SET time_spent_minutes = time_spent_minutes + ? WHERE id = ?', [minutes, id]);
  },

  toggleComplete: (completed, id) => {
    const completedAt = completed === 1 ? new Date().toISOString() : null;
    runQuery('UPDATE tasks SET completed = ?, completed_at = ? WHERE id = ?', [completed, completedAt, id]);
    return getOne('SELECT * FROM tasks WHERE id = ?', [id]);
  },

  delete: (id) => {
    runQuery('DELETE FROM tasks WHERE id = ?', [id]);
  },

  getStats: (projectId) => {
    const result = getOne(`
      SELECT
        COUNT(*) as total,
        SUM(completed) as completed,
        SUM(duration_minutes) as total_duration,
        SUM(time_spent_minutes) as total_time_spent
      FROM tasks
      WHERE project_id = ?
    `, [projectId]);

    // Assurer que les valeurs nulles sont converties en 0
    return {
      total: result?.total || 0,
      completed: result?.completed || 0,
      total_duration: result?.total_duration || 0,
      total_time_spent: result?.total_time_spent || 0
    };
  }
};

// Sessions de travail
const sessionQueries = {
  create: (taskId, startTime) => {
    runQuery('INSERT INTO work_sessions (task_id, start_time) VALUES (?, ?)', [taskId, startTime]);
    const id = getLastInsertId();
    return getOne('SELECT * FROM work_sessions WHERE id = ?', [id]);
  },

  end: (endTime, durationMinutes, id) => {
    runQuery('UPDATE work_sessions SET end_time = ?, duration_minutes = ? WHERE id = ?', [endTime, durationMinutes, id]);
  },

  getByTask: (taskId) => getAll('SELECT * FROM work_sessions WHERE task_id = ? ORDER BY start_time DESC', [taskId]),

  getActive: () => getAll('SELECT * FROM work_sessions WHERE end_time IS NULL'),

  getAll: () => getAll(`
    SELECT ws.*, t.title as task_title, p.name as project_name
    FROM work_sessions ws
    JOIN tasks t ON ws.task_id = t.id
    JOIN projects p ON t.project_id = p.id
    ORDER BY ws.start_time DESC
    LIMIT 100
  `)
};

// Tags
const tagQueries = {
  getAll: () => getAll('SELECT * FROM tags ORDER BY name ASC'),

  getById: (id) => getOne('SELECT * FROM tags WHERE id = ?', [id]),

  create: (name, color) => {
    runQuery('INSERT INTO tags (name, color) VALUES (?, ?)', [name, color]);
    const id = getLastInsertId();
    return getOne('SELECT * FROM tags WHERE id = ?', [id]);
  },

  createWithUser: (name, color, userId) => {
    runQuery('INSERT INTO tags (name, color, user_id) VALUES (?, ?, ?)', [name, color, userId]);
    const id = getLastInsertId();
    return getOne('SELECT * FROM tags WHERE id = ?', [id]);
  },

  delete: (id) => {
    runQuery('DELETE FROM tags WHERE id = ?', [id]);
  },

  getByTask: (taskId) => getAll(`
    SELECT t.* FROM tags t
    JOIN task_tags tt ON t.id = tt.tag_id
    WHERE tt.task_id = ?
  `, [taskId])
};

// Relations tâches-tags
const taskTagQueries = {
  add: (taskId, tagId) => {
    runQuery('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', [taskId, tagId]);
  },

  remove: (taskId, tagId) => {
    runQuery('DELETE FROM task_tags WHERE task_id = ? AND tag_id = ?', [taskId, tagId]);
  },

  removeAllFromTask: (taskId) => {
    runQuery('DELETE FROM task_tags WHERE task_id = ?', [taskId]);
  }
};

// Utilisateurs
const userQueries = {
  getAll: () => getAll('SELECT id, username, email, created_at FROM users'),

  getById: (id) => getOne('SELECT id, username, email, created_at FROM users WHERE id = ?', [id]),

  getByUsername: (username) => getOne('SELECT * FROM users WHERE username = ?', [username]),

  create: async (username, password, email) => {
    // Hasher le mot de passe
    const hashedPassword = await bcrypt.hash(password, 10);
    runQuery('INSERT INTO users (username, password, email) VALUES (?, ?, ?)', [username, hashedPassword, email]);
    return getOne('SELECT id, username, email, created_at FROM users WHERE username = ?', [username]);
  },

  updatePassword: async (id, newPassword) => {
    // Hasher le nouveau mot de passe
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    runQuery('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, id]);
  },

  verifyPassword: async (plainPassword, hashedPassword) => {
    return await bcrypt.compare(plainPassword, hashedPassword);
  }
};

// Sous-tâches
const subtaskQueries = {
  getByTask: (taskId) => getAll('SELECT * FROM subtasks WHERE task_id = ? ORDER BY order_index ASC, created_at ASC', [taskId]),

  getById: (id) => getOne('SELECT * FROM subtasks WHERE id = ?', [id]),

  create: (taskId, description, orderIndex = 0) => {
    runQuery('INSERT INTO subtasks (task_id, description, order_index) VALUES (?, ?, ?)', [taskId, description, orderIndex]);
    const id = getLastInsertId();
    if (!id) {
      console.error('Failed to get last insert ID, trying alternative method');
      // Méthode alternative : récupérer la sous-tâche par ses attributs
      const result = getAll('SELECT * FROM subtasks WHERE task_id = ? AND description = ? ORDER BY id DESC LIMIT 1', [taskId, description]);
      return result.length > 0 ? result[0] : null;
    }
    return getOne('SELECT * FROM subtasks WHERE id = ?', [id]);
  },

  update: (description, id) => {
    runQuery('UPDATE subtasks SET description = ? WHERE id = ?', [description, id]);
    return getOne('SELECT * FROM subtasks WHERE id = ?', [id]);
  },

  toggleComplete: (completed, id) => {
    runQuery('UPDATE subtasks SET completed = ? WHERE id = ?', [completed, id]);
    return getOne('SELECT * FROM subtasks WHERE id = ?', [id]);
  },

  delete: (id) => {
    runQuery('DELETE FROM subtasks WHERE id = ?', [id]);
  },

  deleteByTask: (taskId) => {
    runQuery('DELETE FROM subtasks WHERE task_id = ?', [taskId]);
  },

  updateOrder: (id, orderIndex) => {
    runQuery('UPDATE subtasks SET order_index = ? WHERE id = ?', [orderIndex, id]);
  }
};

module.exports = {
  initDatabase,
  projectQueries,
  taskTypeQueries,
  taskQueries,
  sessionQueries,
  tagQueries,
  taskTagQueries,
  userQueries,
  subtaskQueries
};
