const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase, projectQueries, taskTypeQueries, taskQueries, sessionQueries, tagQueries, taskTagQueries, userQueries, subtaskQueries } = require('./database');
const { authenticateToken, generateToken } = require('./middleware/auth');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ============== ROUTES PROJETS (PROTÉGÉES) ==============

app.get('/api/projects', authenticateToken, (req, res) => {
  try {
    // Filtrer les projets par user_id
    const projects = projectQueries.getAll().filter(p => p.user_id === req.user.id);
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/projects/:id', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.id);
    if (!project) {
      return res.status(404).json({ error: 'Projet non trouvé' });
    }
    // Vérifier que le projet appartient à l'utilisateur
    if (project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/projects', authenticateToken, async (req, res) => {
  try {
    const { name, description, color } = req.body;

    // Créer le projet avec le user_id de l'utilisateur connecté
    const project = await projectQueries.createWithUser(name, description || '', color || '#3b82f6', req.user.id);

    // Créer les types de tâches par défaut pour le nouveau projet
    taskTypeQueries.createDefaultTypes(project.id);

    res.status(201).json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/projects/:id', authenticateToken, (req, res) => {
  try {
    const { name, description, color } = req.body;
    const project = projectQueries.getById(req.params.id);

    // Vérifier que le projet appartient à l'utilisateur
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const updatedProject = projectQueries.update(name, description, color, req.params.id);
    res.json(updatedProject);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/projects/:id', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.id);

    // Vérifier que le projet appartient à l'utilisateur
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    projectQueries.delete(req.params.id);
    res.json({ message: 'Projet supprimé' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/projects/:id/set-current', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.id);

    // Vérifier que le projet appartient à l'utilisateur
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    projectQueries.setCurrentProjectForUser(req.params.id, req.user.id);
    const updatedProject = projectQueries.getById(req.params.id);
    res.json(updatedProject);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/projects/current/active', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getCurrentProjectForUser(req.user.id);
    res.json(project || null);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/projects/:id/stats', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.id);

    // Vérifier que le projet appartient à l'utilisateur
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const stats = taskQueries.getStats(req.params.id);
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES TYPES DE TÂCHES (PROTÉGÉES) ==============

app.get('/api/task-types', authenticateToken, (req, res) => {
  try {
    const types = taskTypeQueries.getAll();
    res.json(types);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/projects/:projectId/task-types', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.projectId);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }
    const types = taskTypeQueries.getByProject(req.params.projectId);
    res.json(types);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/task-types', authenticateToken, (req, res) => {
  try {
    const { project_id, name, color, icon } = req.body;
    if (!project_id || !name) {
      return res.status(400).json({ error: 'project_id et name sont requis' });
    }
    const project = projectQueries.getById(project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }
    const type = taskTypeQueries.create(project_id, name, color || '#10b981', icon || 'circle');
    res.status(201).json(type);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/task-types/:id', authenticateToken, (req, res) => {
  try {
    const { name, color, icon } = req.body;
    const type = taskTypeQueries.update(name, color, icon, req.params.id);
    res.json(type);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/task-types/:id', authenticateToken, (req, res) => {
  try {
    taskTypeQueries.delete(req.params.id);
    res.json({ message: 'Type de tâche supprimé' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES TÂCHES (PROTÉGÉES) ==============

app.get('/api/tasks', authenticateToken, (req, res) => {
  try {
    const tasks = taskQueries.getAll();
    // Ajouter les tags et le type pour chaque tâche
    const tasksWithDetails = tasks.map(task => ({
      ...task,
      tags: tagQueries.getByTask(task.id),
      type: task.type_id ? taskTypeQueries.getById(task.type_id) : null
    }));
    res.json(tasksWithDetails);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/projects/:projectId/tasks', authenticateToken, (req, res) => {
  try {
    const project = projectQueries.getById(req.params.projectId);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }
    const tasks = taskQueries.getByProject(req.params.projectId);
    // Ajouter les tags, le type et les sous-tâches pour chaque tâche
    const tasksWithDetails = tasks.map(task => ({
      ...task,
      tags: tagQueries.getByTask(task.id),
      type: task.type_id ? taskTypeQueries.getById(task.type_id) : null,
      subtasks: subtaskQueries.getByTask(task.id)
    }));
    res.json(tasksWithDetails);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/tasks', authenticateToken, (req, res) => {
  try {
    const { project_id, title, description, duration_minutes, priority, reminder_date, type_id, tags } = req.body;

    const project = projectQueries.getById(project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const task = taskQueries.create(
      project_id,
      title,
      description || '',
      duration_minutes || 0,
      priority || 'medium',
      reminder_date || null,
      type_id || null
    );

    // Ajouter les tags
    if (tags && Array.isArray(tags)) {
      tags.forEach(tagId => {
        taskTagQueries.add(task.id, tagId);
      });
    }

    // Récupérer les informations du type
    const taskType = type_id ? taskTypeQueries.getById(type_id) : null;

    res.status(201).json({
      ...task,
      tags: tagQueries.getByTask(task.id),
      type: taskType
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/tasks/:id', authenticateToken, (req, res) => {
  try {
    const { title, description, duration_minutes, priority, reminder_date, type_id, tags } = req.body;

    const existingTask = taskQueries.getById(req.params.id);
    if (!existingTask) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(existingTask.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const task = taskQueries.update(
      title,
      description,
      duration_minutes,
      priority,
      reminder_date || null,
      type_id || null,
      req.params.id
    );

    // Mettre à jour les tags
    if (tags && Array.isArray(tags)) {
      taskTagQueries.removeAllFromTask(req.params.id);
      tags.forEach(tagId => {
        taskTagQueries.add(req.params.id, tagId);
      });
    }

    // Récupérer les informations du type
    const taskType = task.type_id ? taskTypeQueries.getById(task.type_id) : null;

    res.json({
      ...task,
      tags: tagQueries.getByTask(task.id),
      type: taskType
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/tasks/:id/toggle', authenticateToken, (req, res) => {
  try {
    const task = taskQueries.getById(req.params.id);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const newStatus = task.completed ? 0 : 1;
    const updatedTask = taskQueries.toggleComplete(newStatus, req.params.id);
    const taskType = updatedTask.type_id ? taskTypeQueries.getById(updatedTask.type_id) : null;
    res.json({
      ...updatedTask,
      tags: tagQueries.getByTask(updatedTask.id),
      type: taskType
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/tasks/:id/add-time', authenticateToken, (req, res) => {
  try {
    const { minutes } = req.body;
    const task = taskQueries.getById(req.params.id);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    taskQueries.updateTimeSpent(minutes, req.params.id);
    const updatedTask = taskQueries.getById(req.params.id);
    const taskType = updatedTask.type_id ? taskTypeQueries.getById(updatedTask.type_id) : null;
    res.json({
      ...updatedTask,
      tags: tagQueries.getByTask(updatedTask.id),
      type: taskType
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/tasks/:id', authenticateToken, (req, res) => {
  try {
    const task = taskQueries.getById(req.params.id);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    taskQueries.delete(req.params.id);
    res.json({ message: 'Tâche supprimée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tasks/reminders/upcoming', authenticateToken, (req, res) => {
  try {
    const tasks = taskQueries.getUpcomingReminders();
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES SESSIONS (PROTÉGÉES) ==============

app.get('/api/sessions', authenticateToken, (req, res) => {
  try {
    const sessions = sessionQueries.getAll();
    res.json(sessions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/sessions', authenticateToken, (req, res) => {
  try {
    const { task_id } = req.body;
    const task = taskQueries.getById(task_id);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const session = sessionQueries.create(task_id, new Date().toISOString());
    res.status(201).json(session);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/sessions/:id/end', authenticateToken, (req, res) => {
  try {
    const { duration_minutes } = req.body;
    sessionQueries.end(new Date().toISOString(), duration_minutes, req.params.id);
    res.json({ message: 'Session terminée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES TAGS (PROTÉGÉES) ==============

app.get('/api/tags', authenticateToken, (req, res) => {
  try {
    // Filtrer par user_id
    const tags = tagQueries.getAll().filter(t => t.user_id === req.user.id);
    res.json(tags);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/tags', authenticateToken, (req, res) => {
  try {
    const { name, color } = req.body;
    const tag = tagQueries.createWithUser(name, color || '#6366f1', req.user.id);
    res.status(201).json(tag);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/tags/:id', authenticateToken, (req, res) => {
  try {
    const tag = tagQueries.getById(req.params.id);
    if (!tag) {
      return res.status(404).json({ error: 'Tag non trouvé' });
    }
    if (tag.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }
    tagQueries.delete(req.params.id);
    res.json({ message: 'Tag supprimé' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES SOUS-TÂCHES (PROTÉGÉES) ==============

// Récupérer les sous-tâches d'une tâche
app.get('/api/tasks/:taskId/subtasks', authenticateToken, (req, res) => {
  try {
    const task = taskQueries.getById(req.params.taskId);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const subtasks = subtaskQueries.getByTask(req.params.taskId);
    res.json(subtasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Créer une sous-tâche
app.post('/api/tasks/:taskId/subtasks', authenticateToken, (req, res) => {
  try {
    const { description, order_index } = req.body;

    if (!description) {
      return res.status(400).json({ error: 'La description est requise' });
    }

    const task = taskQueries.getById(req.params.taskId);
    if (!task) {
      return res.status(404).json({ error: 'Tâche non trouvée' });
    }

    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const subtask = subtaskQueries.create(req.params.taskId, description, order_index || 0);
    res.status(201).json(subtask);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Modifier une sous-tâche
app.put('/api/subtasks/:id', authenticateToken, (req, res) => {
  try {
    const { description } = req.body;

    if (!description) {
      return res.status(400).json({ error: 'La description est requise' });
    }

    const subtask = subtaskQueries.getById(req.params.id);
    if (!subtask) {
      return res.status(404).json({ error: 'Sous-tâche non trouvée' });
    }

    const task = taskQueries.getById(subtask.task_id);
    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const updatedSubtask = subtaskQueries.update(description, req.params.id);
    res.json(updatedSubtask);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Basculer l'état d'une sous-tâche
app.patch('/api/subtasks/:id/toggle', authenticateToken, (req, res) => {
  try {
    const subtask = subtaskQueries.getById(req.params.id);
    if (!subtask) {
      return res.status(404).json({ error: 'Sous-tâche non trouvée' });
    }

    const task = taskQueries.getById(subtask.task_id);
    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    const newStatus = subtask.completed ? 0 : 1;
    const updatedSubtask = subtaskQueries.toggleComplete(newStatus, req.params.id);
    res.json(updatedSubtask);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Supprimer une sous-tâche
app.delete('/api/subtasks/:id', authenticateToken, (req, res) => {
  try {
    const subtask = subtaskQueries.getById(req.params.id);
    if (!subtask) {
      return res.status(404).json({ error: 'Sous-tâche non trouvée' });
    }

    const task = taskQueries.getById(subtask.task_id);
    const project = projectQueries.getById(task.project_id);
    if (!project || project.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Accès non autorisé' });
    }

    subtaskQueries.delete(req.params.id);
    res.json({ message: 'Sous-tâche supprimée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============== ROUTES UTILISATEURS (NON PROTÉGÉES) ==============

// Register - Créer un nouveau compte
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, email } = req.body;

    // Validation
    if (!username || !password) {
      return res.status(400).json({ error: 'Username et password sont requis' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 6 caractères' });
    }

    // Vérifier si l'utilisateur existe déjà
    const existingUser = userQueries.getByUsername(username);
    if (existingUser) {
      return res.status(409).json({ error: 'Cet utilisateur existe déjà' });
    }

    // Créer l'utilisateur (le mot de passe sera hashé automatiquement)
    const user = await userQueries.create(username, password, email || '');

    // Générer le token JWT
    const token = generateToken(user);

    res.status(201).json({
      message: 'Compte créé avec succès',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email
      }
    });
  } catch (error) {
    console.error('Erreur register:', error);
    res.status(500).json({ error: error.message });
  }
});

// Login - Se connecter
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    // Validation
    if (!username || !password) {
      return res.status(400).json({ error: 'Username et password sont requis' });
    }

    // Récupérer l'utilisateur
    const user = userQueries.getByUsername(username);
    if (!user) {
      return res.status(401).json({ error: 'Identifiants incorrects' });
    }

    // Vérifier le mot de passe
    const isPasswordValid = await userQueries.verifyPassword(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Identifiants incorrects' });
    }

    // Générer le token JWT
    const token = generateToken(user);

    res.json({
      message: 'Connexion réussie',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email
      }
    });
  } catch (error) {
    console.error('Erreur login:', error);
    res.status(500).json({ error: error.message });
  }
});

// Vérifier le token (utile pour le frontend)
app.get('/api/auth/verify', authenticateToken, (req, res) => {
  res.json({
    valid: true,
    user: req.user
  });
});

// ============== STATISTIQUES (PROTÉGÉES) ==============

app.get('/api/stats/global', authenticateToken, (req, res) => {
  try {
    // Filtrer par user_id
    const userProjects = projectQueries.getAll().filter(p => p.user_id === req.user.id);
    const allTasks = taskQueries.getAll();

    // Filtrer les tâches des projets de l'utilisateur
    const userProjectIds = userProjects.map(p => p.id);
    const userTasks = allTasks.filter(t => userProjectIds.includes(t.project_id));

    const stats = {
      projects: userProjects.length,
      tasks: userTasks.length,
      completed_tasks: userTasks.filter(t => t.completed).length,
      total_time: userTasks.reduce((sum, t) => sum + (t.time_spent_minutes || 0), 0),
      by_project: userProjects.map(p => ({
        name: p.name,
        color: p.color,
        ...taskQueries.getStats(p.id)
      }))
    };

    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Page principale
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialiser la base de données puis démarrer le serveur
(async () => {
  try {
    await initDatabase();
    console.log('Base de données initialisée');

    app.listen(PORT, () => {
      console.log(`Serveur démarré sur http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Erreur d\'initialisation:', error);
    process.exit(1);
  }
})();
