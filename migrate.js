const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'todo.db');

async function migrate() {
  const SQL = await initSqlJs();

  if (!fs.existsSync(DB_PATH)) {
    console.log('❌ Aucune base de données existante trouvée.');
    return;
  }

  const buffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buffer);

  console.log('🔄 Migration en cours...');

  try {
    // 1. Créer la table task_types
    console.log('➡️  Création de la table task_types...');
    db.run(`
      CREATE TABLE IF NOT EXISTS task_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        color TEXT DEFAULT '#10b981',
        icon TEXT DEFAULT 'circle',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
    `);

    // 2. Créer les types par défaut pour chaque projet existant
    console.log('➡️  Création des types par défaut pour chaque projet...');
    const projects = db.exec('SELECT id FROM projects');

    if (projects.length > 0 && projects[0].values.length > 0) {
      const defaultTypes = [
        { name: 'Bug', color: '#ef4444', icon: 'bug' },
        { name: 'Feature', color: '#10b981', icon: 'star' },
        { name: 'Enhancement', color: '#3b82f6', icon: 'arrow-up' },
        { name: 'Documentation', color: '#8b5cf6', icon: 'book' }
      ];

      projects[0].values.forEach(([projectId]) => {
        defaultTypes.forEach(type => {
          db.run(
            'INSERT INTO task_types (project_id, name, color, icon) VALUES (?, ?, ?, ?)',
            [projectId, type.name, type.color, type.icon]
          );
        });
        console.log(`   ✅ Types créés pour le projet ID ${projectId}`);
      });
    }

    // 3. Recréer la table tasks avec la colonne type_id
    console.log('➡️  Migration de la table tasks...');

    // Sauvegarder les données existantes
    db.run(`
      CREATE TABLE tasks_backup AS SELECT * FROM tasks;
    `);

    // Supprimer l'ancienne table
    db.run('DROP TABLE tasks;');

    // Créer la nouvelle table avec type_id
    db.run(`
      CREATE TABLE tasks (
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
    `);

    // Restaurer les données (type_id sera NULL pour les anciennes tâches)
    db.run(`
      INSERT INTO tasks (id, project_id, title, description, duration_minutes, time_spent_minutes,
                        completed, priority, reminder_date, created_at, completed_at)
      SELECT id, project_id, title, description, duration_minutes, time_spent_minutes,
             completed, priority, reminder_date, created_at, completed_at
      FROM tasks_backup;
    `);

    // Nettoyer
    db.run('DROP TABLE tasks_backup;');

    // 4. Créer les index
    console.log('➡️  Création des index...');
    db.run('CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_task_types_project ON task_types(project_id);');

    // Sauvegarder
    const data = db.export();
    const newBuffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, newBuffer);

    console.log('✅ Migration terminée avec succès!');
    console.log('⚠️  Note: Les tâches existantes n\'ont pas de type assigné. Vous devrez les modifier pour leur assigner un type.');

  } catch (error) {
    console.error('❌ Erreur lors de la migration:', error);
    process.exit(1);
  }
}

migrate();
