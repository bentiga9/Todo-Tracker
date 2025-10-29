const API_URL = 'http://localhost:3000/api';

let currentProject = null;
let projects = [];
let tasks = [];
let tags = [];
let taskTypes = [];
let activeTimers = new Map();
let currentUser = null;
let reminderCheckInterval = null;
let activeFilters = new Set(['all']); // Tous les tags sont affichés par défaut

// ============== AUTHENTIFICATION ==============

function getAuthToken() {
  return localStorage.getItem('token');
}

async function fetchWithAuth(url, options = {}) {
  const token = getAuthToken();

  if (!token) {
    // Rediriger vers la page de login
    window.location.href = '/login.html';
    throw new Error('Non authentifié');
  }

  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
    'Authorization': `Bearer ${token}`
  };

  const response = await fetch(url, { ...options, headers });

  // Si non autorisé, rediriger vers login
  if (response.status === 401 || response.status === 403) {
    localStorage.clear();
    window.location.href = '/login.html';
    throw new Error('Session expirée');
  }

  return response;
}

// ============== INITIALISATION ==============

document.addEventListener('DOMContentLoaded', async () => {
  // Vérifier l'authentification
  const token = getAuthToken();
  if (!token) {
    window.location.href = '/login.html';
    return;
  }

  // Vérifier la validité du token
  try {
    const response = await fetchWithAuth(`${API_URL}/auth/verify`);
    if (!response.ok) {
      throw new Error('Token invalide');
    }
    const data = await response.json();
    currentUser = data.user;
  } catch (error) {
    console.error('Erreur d\'authentification:', error);
    localStorage.clear();
    window.location.href = '/login.html';
    return;
  }

  // Charger le thème sauvegardé
  const savedTheme = localStorage.getItem('theme') || 'light';
  if (savedTheme === 'dark') {
    document.documentElement.classList.add('dark');
  }

  // Afficher les infos utilisateur
  if (currentUser) {
    document.getElementById('userName').textContent = currentUser.username;
    document.getElementById('userInfo').classList.remove('hidden');
    document.getElementById('logoutBtn').classList.remove('hidden');
  }

  await loadProjects();
  await loadCurrentProject();
  await loadTags(); // renderFilters() est appelé dans loadTags()

  // Demander la permission pour les notifications
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // Vérifier les rappels toutes les minutes
  reminderCheckInterval = setInterval(checkReminders, 60000);
  checkReminders();
});

// ============== THÈME ==============

function toggleTheme() {
  document.documentElement.classList.toggle('dark');
  const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  localStorage.setItem('theme', theme);
}

// ============== AUTHENTIFICATION ==============

function handleLogout() {
  if (confirm('Êtes-vous sûr de vouloir vous déconnecter ?')) {
    localStorage.removeItem('currentUser');
    currentUser = null;
    window.location.href = '/login.html';
  }
}

// ============== FILTRES DYNAMIQUES ==============

function renderFilters() {
  const filtersList = document.getElementById('filtersList');

  // Filtre "Tous" toujours présent
  let filtersHTML = `
    <label class="flex items-center cursor-pointer">
      <input type="checkbox" checked onchange="toggleFilter('all')" class="filter-checkbox mr-2 h-4 w-4 text-blue-600 rounded">
      <span class="text-sm text-gray-700 dark:text-gray-300">✅ Tous</span>
    </label>
  `;

  // Ajouter un filtre pour chaque tag existant
  tags.forEach(tag => {
    filtersHTML += `
      <label class="flex items-center cursor-pointer">
        <input type="checkbox" checked onchange="toggleFilter(${tag.id})" class="filter-checkbox mr-2 h-4 w-4 rounded" style="color: ${tag.color}">
        <span class="text-sm text-gray-700 dark:text-gray-300" style="color: ${tag.color}">⬤ ${tag.name}</span>
      </label>
    `;
  });

  // Filtre "Complétés"
  filtersHTML += `
    <label class="flex items-center cursor-pointer">
      <input type="checkbox" onchange="toggleFilter('completed')" class="filter-checkbox mr-2 h-4 w-4 text-gray-600 rounded">
      <span class="text-sm text-gray-700 dark:text-gray-300">✔️ Complétés</span>
    </label>
  `;

  filtersList.innerHTML = filtersHTML;

  // Masquer la section filtres si aucun tag n'existe
  const filtersContainer = document.getElementById('filtersContainer');
  if (tags.length === 0) {
    filtersContainer.classList.add('hidden');
  } else {
    filtersContainer.classList.remove('hidden');
  }
}

// ============== FILTRES ==============

function toggleFilter(filterType) {
  if (filterType === 'all') {
    if (activeFilters.has('all')) {
      // Décocher tout
      activeFilters.clear();
      document.querySelectorAll('.filter-checkbox').forEach(cb => cb.checked = false);
    } else {
      // Tout cocher
      activeFilters = new Set(['all']);
      tags.forEach(tag => activeFilters.add(tag.id));
      activeFilters.add('completed');
      document.querySelectorAll('.filter-checkbox').forEach(cb => cb.checked = true);
    }
  } else {
    if (activeFilters.has(filterType)) {
      activeFilters.delete(filterType);
      activeFilters.delete('all'); // Décocher "Tous" si on décoche un filtre
      const allCheckbox = document.querySelector('input[onchange*="toggleFilter(\'all\')"]');
      if (allCheckbox) allCheckbox.checked = false;
    } else {
      activeFilters.add(filterType);
      // Si tous les filtres sont cochés, cocher "Tous"
      if (activeFilters.size === tags.length + 1) { // +1 pour 'completed'
        activeFilters.add('all');
        const allCheckbox = document.querySelector('input[onchange*="toggleFilter(\'all\')"]');
        if (allCheckbox) allCheckbox.checked = true;
      }
    }
  }

  renderTasks();
}

function shouldShowTask(task) {
  // Si aucun filtre actif, ne rien afficher
  if (activeFilters.size === 0) return false;

  // Si "Tous" est coché, tout afficher (sauf complétés si pas coché)
  if (activeFilters.has('all')) {
    if (task.completed && !activeFilters.has('completed')) return false;
    return true;
  }

  // Filtre par statut complété
  if (task.completed) {
    return activeFilters.has('completed');
  }

  // Si la tâche n'est pas complétée mais seul le filtre "completed" est actif
  if (activeFilters.has('completed') && activeFilters.size === 1) {
    return false;
  }

  // Filtre par tags (utiliser les IDs)
  if (task.tags && task.tags.length > 0) {
    const taskTagIds = task.tags.map(tag => tag.id);
    for (const tagId of taskTagIds) {
      if (activeFilters.has(tagId)) {
        return true;
      }
    }
    return false;
  }

  // Si pas de tags et des filtres de tags sont actifs, ne pas afficher
  if (activeFilters.size > 0) {
    // Si uniquement le filtre "completed" est actif
    return activeFilters.has('completed') && task.completed;
  }

  return false;
}

// ============== PROJETS ==============

async function loadProjects() {
  try {
    const response = await fetchWithAuth(`${API_URL}/projects`);
    projects = await response.json();
    renderProjects();
  } catch (error) {
    console.error('Erreur chargement projets:', error);
  }
}

async function loadCurrentProject() {
  try {
    const response = await fetchWithAuth(`${API_URL}/projects/current/active`);
    currentProject = await response.json();
    renderCurrentProject();
    if (currentProject) {
      await loadTasks(currentProject.id);
    }
  } catch (error) {
    console.error('Erreur chargement projet actuel:', error);
  }
}

function renderProjects() {
  const container = document.getElementById('projectsList');
  if (projects.length === 0) {
    container.innerHTML = '<p class="text-gray-500 dark:text-gray-400 text-sm">Aucun projet</p>';
    return;
  }

  container.innerHTML = projects.map(project => `
    <div class="border-l-4 p-3 rounded hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer transition ${
      project.is_current ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-500' : 'border-gray-300 dark:border-gray-600'
    }" style="border-left-color: ${project.color}">
      <div class="flex justify-between items-start">
        <div class="flex-1" onclick="setCurrentProject(${project.id})">
          <h3 class="font-semibold text-gray-800 dark:text-white">${project.name}</h3>
          ${project.description ? `<p class="text-sm text-gray-600 dark:text-gray-400 mt-1">${project.description}</p>` : ''}
          ${project.is_current ? '<span class="text-xs text-blue-600 dark:text-blue-400 font-medium mt-1 inline-block">Actif</span>' : ''}
        </div>
        <div class="flex gap-1 ml-2">
          <button onclick="event.stopPropagation(); showProjectDetail(${project.id})" class="text-gray-500 hover:text-purple-600 dark:text-gray-400 dark:hover:text-purple-400 p-1" title="Voir les détails">
            <i class="fas fa-info-circle text-sm"></i>
          </button>
          <button onclick="event.stopPropagation(); editProject(${project.id})" class="text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 p-1">
            <i class="fas fa-edit text-sm"></i>
          </button>
          <button onclick="event.stopPropagation(); deleteProject(${project.id})" class="text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 p-1">
            <i class="fas fa-trash text-sm"></i>
          </button>
        </div>
      </div>
    </div>
  `).join('');
}

async function renderCurrentProject() {
  if (!currentProject) {
    document.getElementById('currentProjectName').textContent = 'Aucun projet sélectionné';
    document.getElementById('currentProjectDesc').textContent = '';
    document.getElementById('currentProgressPercent').textContent = '0%';
    document.getElementById('currentProgressText').textContent = '0/0 tâches';
    return;
  }

  document.getElementById('currentProjectName').textContent = currentProject.name;
  document.getElementById('currentProjectDesc').textContent = currentProject.description || '';

  try {
    const response = await fetchWithAuth(`${API_URL}/projects/${currentProject.id}/stats`);
    const stats = await response.json();
    const percent = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
    document.getElementById('currentProgressPercent').textContent = `${percent}%`;
    document.getElementById('currentProgressText').textContent = `${stats.completed}/${stats.total} tâches`;
  } catch (error) {
    console.error('Erreur chargement stats:', error);
  }
}

function showProjectModal(projectId = null) {
  document.getElementById('projectModal').classList.remove('hidden');
  document.getElementById('projectForm').reset();

  if (projectId) {
    const project = projects.find(p => p.id === projectId);
    if (project) {
      document.getElementById('projectModalTitle').textContent = 'Modifier le Projet';
      document.getElementById('projectId').value = project.id;
      document.getElementById('projectName').value = project.name;
      document.getElementById('projectDescription').value = project.description || '';
      document.getElementById('projectColor').value = project.color;
    }
  } else {
    document.getElementById('projectModalTitle').textContent = 'Nouveau Projet';
    document.getElementById('projectId').value = '';
  }
}

function closeProjectModal() {
  document.getElementById('projectModal').classList.add('hidden');
}

document.getElementById('projectForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const projectId = document.getElementById('projectId').value;
  const data = {
    name: document.getElementById('projectName').value,
    description: document.getElementById('projectDescription').value,
    color: document.getElementById('projectColor').value
  };

  try {
    const url = projectId ? `${API_URL}/projects/${projectId}` : `${API_URL}/projects`;
    const method = projectId ? 'PUT' : 'POST';
    await fetchWithAuth(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    closeProjectModal();
    await loadProjects();
  } catch (error) {
    console.error('Erreur sauvegarde projet:', error);
  }
});

function editProject(projectId) {
  showProjectModal(projectId);
}

async function deleteProject(projectId) {
  if (!confirm('Supprimer ce projet et toutes ses tâches ?')) return;
  try {
    await fetchWithAuth(`${API_URL}/projects/${projectId}`, { method: 'DELETE' });
    await loadProjects();
    if (currentProject && currentProject.id === projectId) {
      currentProject = null;
      await loadCurrentProject();
    }
  } catch (error) {
    console.error('Erreur suppression projet:', error);
  }
}

async function setCurrentProject(projectId) {
  try {
    await fetchWithAuth(`${API_URL}/projects/${projectId}/set-current`, { method: 'POST' });
    await loadProjects();
    await loadCurrentProject();
  } catch (error) {
    console.error('Erreur définition projet actuel:', error);
  }
}

// ============== VUE DÉTAILLÉE PROJET ==============

let selectedProjectId = null;

async function showProjectDetail(projectId) {
  selectedProjectId = projectId;
  const project = projects.find(p => p.id === projectId);
  if (!project) return;

  // Afficher les infos de base
  document.getElementById('projectDetailName').textContent = project.name;
  document.getElementById('projectDetailDescription').textContent = project.description || 'Aucune description';
  document.getElementById('projectDetailColor').style.backgroundColor = project.color;

  try {
    // Charger les statistiques du projet
    const statsResponse = await fetchWithAuth(`${API_URL}/projects/${projectId}/stats`);
    const stats = await statsResponse.json();

    // Charger les tâches du projet
    const tasksResponse = await fetchWithAuth(`${API_URL}/projects/${projectId}/tasks`);
    const projectTasks = await tasksResponse.json();

    // Calculer les stats
    const totalTasks = projectTasks.length;
    const completedTasks = projectTasks.filter(t => t.completed).length;
    const totalTimeSpent = projectTasks.reduce((sum, t) => sum + (t.time_spent_minutes || 0), 0);
    const totalEstimated = projectTasks.reduce((sum, t) => sum + (t.duration_minutes || 0), 0);
    const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    // Afficher les statistiques
    document.getElementById('projectDetailTotalTasks').textContent = totalTasks;
    document.getElementById('projectDetailCompletedTasks').textContent = completedTasks;
    document.getElementById('projectDetailTimeSpent').textContent = formatMinutesToHours(totalTimeSpent);
    document.getElementById('projectDetailProgress').textContent = `${progressPercent}%`;
    document.getElementById('projectDetailProgressText').textContent = `${completedTasks}/${totalTasks} tâches`;
    document.getElementById('projectDetailProgressBar').style.width = `${progressPercent}%`;
    document.getElementById('projectDetailEstimatedTime').textContent = formatMinutesToHoursDetailed(totalEstimated);
    document.getElementById('projectDetailActualTime').textContent = formatMinutesToHoursDetailed(totalTimeSpent);

    // Afficher la liste des tâches
    const tasksList = document.getElementById('projectDetailTasksList');
    if (projectTasks.length === 0) {
      tasksList.innerHTML = '<p class="text-gray-500 dark:text-gray-400 text-sm">Aucune tâche dans ce projet</p>';
    } else {
      tasksList.innerHTML = projectTasks.map(task => `
        <div class="bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg">
          <div class="flex items-start gap-3">
            <div class="flex-shrink-0 mt-1">
              ${task.completed
                ? '<i class="fas fa-check-circle text-green-500 text-lg"></i>'
                : '<i class="far fa-circle text-gray-400 text-lg"></i>'
              }
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2">
                <h5 class="font-medium text-gray-800 dark:text-white ${task.completed ? 'line-through' : ''}">${task.title}</h5>
                ${task.type ? `<span class="tag" style="background-color: ${task.type.color}33; color: ${task.type.color}; border: 1px solid ${task.type.color}; font-weight: 600;">${task.type.name}</span>` : ''}
              </div>
              ${task.description ? `<p class="text-sm text-gray-600 dark:text-gray-400 mt-1">${task.description}</p>` : ''}
              <div class="flex flex-wrap gap-2 mt-2 text-xs">
                ${task.priority ? `<span class="px-2 py-1 rounded ${
                  task.priority === 'high' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                  task.priority === 'medium' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                  'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                }">Priorité ${task.priority === 'high' ? 'haute' : task.priority === 'medium' ? 'moyenne' : 'basse'}</span>` : ''}
                ${task.duration_minutes ? `<span class="px-2 py-1 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"><i class="fas fa-clock mr-1"></i>${task.duration_minutes} min</span>` : ''}
                ${task.time_spent_minutes ? `<span class="px-2 py-1 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400"><i class="fas fa-hourglass-half mr-1"></i>${task.time_spent_minutes} min</span>` : ''}
              </div>
              ${task.tags && task.tags.length > 0 ? `
                <div class="flex flex-wrap gap-1 mt-2">
                  ${task.tags.map(tag => `<span class="tag" style="background-color: ${tag.color}20; color: ${tag.color}; border: 1px solid ${tag.color};">${tag.name}</span>`).join('')}
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `).join('');
    }

    // Gérer le bouton "Définir comme actuel"
    if (project.is_current) {
      document.getElementById('setCurrentProjectBtn').disabled = true;
      document.getElementById('setCurrentProjectBtn').innerHTML = '<i class="fas fa-star mr-2"></i>Projet actuel';
      document.getElementById('setCurrentProjectBtn').classList.add('opacity-50', 'cursor-not-allowed');
    } else {
      document.getElementById('setCurrentProjectBtn').disabled = false;
      document.getElementById('setCurrentProjectBtn').innerHTML = '<i class="fas fa-star mr-2"></i>Définir comme projet actuel';
      document.getElementById('setCurrentProjectBtn').classList.remove('opacity-50', 'cursor-not-allowed');
    }

    // Afficher le modal
    document.getElementById('projectDetailModal').classList.remove('hidden');
  } catch (error) {
    console.error('Erreur chargement détails projet:', error);
  }
}

function closeProjectDetailModal() {
  document.getElementById('projectDetailModal').classList.add('hidden');
  selectedProjectId = null;
}

async function setAsCurrentProjectFromDetail() {
  if (selectedProjectId) {
    await setCurrentProject(selectedProjectId);
    closeProjectDetailModal();
  }
}

function formatMinutesToHours(minutes) {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h` : `${minutes}m`;
}

function formatMinutesToHoursDetailed(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) {
    return `${hours}h ${mins}m`;
  } else if (hours > 0) {
    return `${hours}h`;
  } else {
    return `${mins}m`;
  }
}

// ============== TÂCHES ==============

async function loadTasks(projectId) {
  if (!projectId) {
    document.getElementById('tasksList').innerHTML = '<p class="text-gray-500 dark:text-gray-400 text-sm">Sélectionnez un projet</p>';
    return;
  }

  try {
    const response = await fetchWithAuth(`${API_URL}/projects/${projectId}/tasks`);
    tasks = await response.json();
    renderTasks();
  } catch (error) {
    console.error('Erreur chargement tâches:', error);
  }
}

function renderTasks() {
  const container = document.getElementById('tasksList');
  if (tasks.length === 0) {
    container.innerHTML = '<p class="text-gray-500 dark:text-gray-400 text-sm">Aucune tâche</p>';
    return;
  }

  // Filtrer les tâches selon les filtres actifs
  const filteredTasks = tasks.filter(task => shouldShowTask(task));

  if (filteredTasks.length === 0) {
    container.innerHTML = '<p class="text-gray-500 dark:text-gray-400 text-sm">Aucune tâche correspondant aux filtres</p>';
    return;
  }

  const priorityColors = {
    high: 'border-red-500 bg-red-50 dark:bg-red-900/20',
    medium: 'border-yellow-500 bg-yellow-50 dark:bg-yellow-900/20',
    low: 'border-green-500 bg-green-50 dark:bg-green-900/20'
  };

  const priorityLabels = { high: 'Haute', medium: 'Moyenne', low: 'Basse' };

  container.innerHTML = filteredTasks.map(task => {
    const isTimerActive = activeTimers.has(task.id);
    const timePercent = task.duration_minutes > 0 ? Math.min((task.time_spent_minutes / task.duration_minutes) * 100, 100) : 0;
    const tagsHtml = task.tags && task.tags.length > 0 ? task.tags.map(tag =>
      `<span class="tag" style="background-color: ${tag.color}33; color: ${tag.color}; border: 1px solid ${tag.color}">${tag.name}</span>`
    ).join('') : '';
    const typeHtml = task.type ? `<span class="tag" style="background-color: ${task.type.color}33; color: ${task.type.color}; border: 1px solid ${task.type.color}; font-weight: 600;">${task.type.name}</span>` : '';

    return `
      <div class="border-l-4 p-4 rounded-lg ${priorityColors[task.priority]} ${task.completed ? 'opacity-60' : ''} transition">
        <div class="flex items-start justify-between">
          <div class="flex items-start flex-1">
            <input type="checkbox" ${task.completed ? 'checked' : ''} onchange="toggleTask(${task.id})"
              class="mt-1 mr-3 h-5 w-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer">
            <div class="flex-1">
              <div class="flex items-center gap-2 mb-1">
                <h3 class="font-semibold text-gray-800 dark:text-white ${task.completed ? 'line-through' : ''}">${task.title}</h3>
                ${typeHtml}
              </div>
              ${task.description ? `<p class="text-sm text-gray-600 dark:text-gray-400 mt-1">${task.description}</p>` : ''}
              ${tagsHtml ? `<div class="mt-2">${tagsHtml}</div>` : ''}
              ${task.subtasks && task.subtasks.length > 0 ? `
                <div class="mt-3 pl-3 border-l-2 border-blue-300 dark:border-blue-600">
                  <div class="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <i class="fas fa-list-check mr-1"></i>Étapes (${task.subtasks.filter(st => st.completed).length}/${task.subtasks.length})
                  </div>
                  <div class="space-y-1 max-h-48 overflow-y-auto">
                    ${task.subtasks.map(subtask => `
                      <div class="flex items-center gap-2 text-xs ${subtask.completed ? 'text-gray-400 dark:text-gray-500' : 'text-gray-600 dark:text-gray-400'} cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700 rounded px-1 py-0.5 transition" onclick="toggleSubtaskFromList(${subtask.id}, ${task.id})">
                        <input type="checkbox" ${subtask.completed ? 'checked' : ''} class="w-3 h-3 text-green-600 rounded pointer-events-none">
                        <span class="${subtask.completed ? 'line-through' : ''}">${subtask.description}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
              <div class="flex gap-2 items-center mt-2 text-xs text-gray-600 dark:text-gray-400 flex-wrap">
                <span class="bg-white dark:bg-gray-700 px-2 py-1 rounded">${priorityLabels[task.priority]}</span>
                <span class="bg-white dark:bg-gray-700 px-2 py-1 rounded"><i class="far fa-clock"></i> ${task.duration_minutes} min</span>
                <span class="bg-white dark:bg-gray-700 px-2 py-1 rounded" id="time-spent-${task.id}"><i class="fas fa-hourglass-half"></i> ${task.time_spent_minutes} min</span>
                ${task.reminder_date ? `<span class="bg-white dark:bg-gray-700 px-2 py-1 rounded"><i class="fas fa-bell"></i> ${new Date(task.reminder_date).toLocaleString('fr-FR', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})}</span>` : ''}
              </div>
              ${task.duration_minutes > 0 ? `
                <div class="mt-2">
                  <div class="h-2 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                    <div id="progress-bar-${task.id}" class="h-full bg-blue-500 transition-all" style="width: ${timePercent}%"></div>
                  </div>
                  <p id="progress-text-${task.id}" class="text-xs text-gray-600 dark:text-gray-400 mt-1">${Math.round(timePercent)}% du temps utilisé</p>
                </div>
              ` : ''}
            </div>
          </div>
          <div class="flex gap-2 ml-4">
            ${!task.completed ? `
              <button onclick="${isTimerActive ? `stopTimer(${task.id})` : `startTimer(${task.id})`}"
                class="${isTimerActive ? 'bg-red-500 hover:bg-red-600 task-timer-active' : 'bg-blue-500 hover:bg-blue-600'} text-white px-3 py-1 rounded text-sm transition">
                <i class="fas fa-${isTimerActive ? 'stop' : 'play'}"></i>
                ${isTimerActive ? '<span id="timer-' + task.id + '">00:00</span>' : ''}
              </button>
            ` : ''}
            <button onclick="editTask(${task.id})" class="text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 p-1">
              <i class="fas fa-edit"></i>
            </button>
            <button onclick="deleteTask(${task.id})" class="text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 p-1">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function showTaskModal(taskId = null) {
  if (!currentProject) {
    alert('Veuillez d\'abord sélectionner un projet');
    return;
  }

  document.getElementById('taskModal').classList.remove('hidden');
  document.getElementById('taskForm').reset();
  renderTaskTagsSelect();

  if (taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      document.getElementById('taskModalTitle').textContent = 'Modifier la Tâche';
      document.getElementById('taskId').value = task.id;
      document.getElementById('taskProjectId').value = task.project_id;
      document.getElementById('taskTitle').value = task.title;
      document.getElementById('taskDescription').value = task.description || '';
      document.getElementById('taskDuration').value = task.duration_minutes;
      document.getElementById('taskPriority').value = task.priority;
      if (task.reminder_date) {
        const date = new Date(task.reminder_date);
        const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        document.getElementById('taskReminder').value = localDate;
      }
      // Sélectionner les tags
      setTimeout(() => {
        if (task.tags) {
          task.tags.forEach(tag => {
            const checkbox = document.querySelector(`input[type="checkbox"][value="${tag.id}"]`);
            if (checkbox) checkbox.checked = true;
          });
        }
      }, 100);

      // Charger les sous-tâches
      document.getElementById('subtasksSection').classList.remove('hidden');
      document.getElementById('addSubtaskBtn').classList.remove('hidden');
      document.getElementById('subtasksNewTaskMessage').classList.add('hidden');
      await loadSubtasks(taskId);
    }
  } else {
    document.getElementById('taskModalTitle').textContent = 'Nouvelle Tâche';
    document.getElementById('taskId').value = '';
    document.getElementById('taskProjectId').value = currentProject.id;

    // Afficher la section mais avec le message informatif
    document.getElementById('subtasksSection').classList.remove('hidden');
    document.getElementById('addSubtaskBtn').classList.add('hidden');
    document.getElementById('subtasksNewTaskMessage').classList.remove('hidden');
    document.getElementById('subtasksList').innerHTML = '';
    currentSubtasks = [];
  }
}

function closeTaskModal() {
  document.getElementById('taskModal').classList.add('hidden');
}

// ============== GESTION DES SOUS-TÂCHES ==============

let currentSubtasks = [];

async function loadSubtasks(taskId) {
  try {
    const response = await fetchWithAuth(`${API_URL}/tasks/${taskId}/subtasks`);
    if (response.ok) {
      currentSubtasks = await response.json();
      renderSubtasks();
    }
  } catch (error) {
    console.error('Erreur lors du chargement des sous-tâches:', error);
  }
}

function renderSubtasks() {
  const container = document.getElementById('subtasksList');

  // Filtrer les sous-tâches nulles ou invalides
  const validSubtasks = currentSubtasks.filter(st => st && st.id);

  if (validSubtasks.length === 0) {
    container.innerHTML = '<p class="text-xs text-gray-500 dark:text-gray-400 italic">Aucune étape ajoutée</p>';
    return;
  }

  container.innerHTML = validSubtasks.map(subtask => `
    <div class="flex items-center gap-2 p-2 bg-gray-50 dark:bg-gray-700 rounded">
      <input type="checkbox"
        ${subtask.completed ? 'checked' : ''}
        onchange="toggleSubtask(${subtask.id})"
        class="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500">
      <span class="flex-1 text-sm ${subtask.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-300'}">${subtask.description}</span>
      <button type="button" onclick="deleteSubtask(${subtask.id})" class="text-red-500 hover:text-red-600 text-xs">
        <i class="fas fa-trash"></i>
      </button>
    </div>
  `).join('');
}

function addSubtaskInput() {
  const container = document.getElementById('subtasksList');

  // Vérifier s'il y a déjà un input en cours
  if (container.querySelector('.subtask-input')) {
    return;
  }

  const inputHtml = `
    <div class="flex items-center gap-2 p-2 bg-blue-50 dark:bg-blue-900/20 rounded subtask-input">
      <input type="text"
        id="newSubtaskInput"
        placeholder="Description de l'étape..."
        class="flex-1 text-sm px-2 py-1 border border-blue-300 dark:border-blue-600 dark:bg-gray-700 dark:text-white rounded focus:ring-2 focus:ring-blue-500"
        onkeydown="if(event.key==='Enter'){event.preventDefault();saveNewSubtask();}else if(event.key==='Escape'){cancelSubtaskInput();}">
      <button type="button" onclick="saveNewSubtask()" class="text-green-600 hover:text-green-700 text-sm" title="Valider (Entrée)">
        <i class="fas fa-check"></i>
      </button>
      <button type="button" onclick="cancelSubtaskInput()" class="text-gray-500 hover:text-gray-600 text-sm" title="Annuler (Échap)">
        <i class="fas fa-times"></i>
      </button>
    </div>
  `;

  if (currentSubtasks.length === 0) {
    container.innerHTML = inputHtml;
  } else {
    container.insertAdjacentHTML('beforeend', inputHtml);
  }

  // Focus sur l'input
  setTimeout(() => {
    document.getElementById('newSubtaskInput')?.focus();
  }, 50);
}

async function saveNewSubtask() {
  const input = document.getElementById('newSubtaskInput');
  const description = input?.value.trim();

  if (!description) {
    alert('Veuillez entrer une description');
    return;
  }

  const taskId = document.getElementById('taskId').value;
  if (!taskId) {
    alert('Veuillez d\'abord enregistrer la tâche');
    return;
  }

  try {
    const response = await fetchWithAuth(`${API_URL}/tasks/${taskId}/subtasks`, {
      method: 'POST',
      body: JSON.stringify({
        description,
        order_index: currentSubtasks.length
      })
    });

    if (!response.ok) {
      const error = await response.json();
      console.error('Erreur API:', error);
      alert(error.error || 'Erreur lors de l\'ajout de la sous-tâche');
      return;
    }

    const newSubtask = await response.json();
    console.log('Sous-tâche créée:', newSubtask);

    if (!newSubtask || !newSubtask.id) {
      console.error('Réponse invalide:', newSubtask);
      alert('Erreur: la sous-tâche n\'a pas été créée correctement');
      return;
    }

    currentSubtasks.push(newSubtask);
    renderSubtasks();
  } catch (error) {
    console.error('Erreur complète:', error);
    // Vérifier si c'est une erreur de redirection (token expiré)
    if (error.message === 'Non authentifié' || error.message === 'Session expirée') {
      // La redirection va se faire automatiquement, pas besoin d'alerter
      return;
    }
    alert('Erreur lors de l\'ajout de la sous-tâche: ' + error.message);
  }
}

function cancelSubtaskInput() {
  renderSubtasks();
}

async function toggleSubtask(subtaskId) {
  try {
    const response = await fetchWithAuth(`${API_URL}/subtasks/${subtaskId}/toggle`, {
      method: 'PATCH'
    });

    if (response.ok) {
      const updatedSubtask = await response.json();
      const index = currentSubtasks.findIndex(s => s.id === subtaskId);
      if (index !== -1) {
        currentSubtasks[index] = updatedSubtask;
        renderSubtasks();
      }
    }
  } catch (error) {
    console.error('Erreur:', error);
    alert('Erreur lors de la mise à jour de la sous-tâche');
  }
}

async function deleteSubtask(subtaskId) {
  if (!confirm('Supprimer cette étape ?')) {
    return;
  }

  try {
    const response = await fetchWithAuth(`${API_URL}/subtasks/${subtaskId}`, {
      method: 'DELETE'
    });

    if (response.ok) {
      currentSubtasks = currentSubtasks.filter(s => s.id !== subtaskId);
      renderSubtasks();
    }
  } catch (error) {
    console.error('Erreur:', error);
    alert('Erreur lors de la suppression de la sous-tâche');
  }
}

// Basculer une sous-tâche depuis la liste principale
async function toggleSubtaskFromList(subtaskId, taskId) {
  try {
    const response = await fetchWithAuth(`${API_URL}/subtasks/${subtaskId}/toggle`, {
      method: 'PATCH'
    });

    if (response.ok) {
      const updatedSubtask = await response.json();

      // Mettre à jour la sous-tâche dans le tableau local
      const task = tasks.find(t => t.id === taskId);
      if (task && task.subtasks) {
        const subtaskIndex = task.subtasks.findIndex(st => st.id === subtaskId);
        if (subtaskIndex !== -1) {
          task.subtasks[subtaskIndex] = updatedSubtask;
        }
      }

      // Re-render uniquement les tâches (sans recharger depuis l'API)
      renderTasks();
    }
  } catch (error) {
    console.error('Erreur:', error);
    alert('Erreur lors de la mise à jour de la sous-tâche');
  }
}

function renderTaskTagsSelect() {
  const container = document.getElementById('taskTagsSelect');
  if (tags.length === 0) {
    container.innerHTML = '<p class="text-xs text-gray-500 dark:text-gray-400">Aucun tag disponible</p>';
    return;
  }

  container.innerHTML = tags.map(tag => `
    <label class="inline-flex items-center cursor-pointer">
      <input type="checkbox" value="${tag.id}" class="mr-1">
      <span class="tag" style="background-color: ${tag.color}33; color: ${tag.color}; border: 1px solid ${tag.color}">${tag.name}</span>
    </label>
  `).join('');
}

document.getElementById('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const taskId = document.getElementById('taskId').value;
  const reminderValue = document.getElementById('taskReminder').value;

  // Récupérer les tags sélectionnés
  const selectedTags = Array.from(document.querySelectorAll('#taskTagsSelect input:checked')).map(cb => parseInt(cb.value));

  const data = {
    project_id: parseInt(document.getElementById('taskProjectId').value),
    title: document.getElementById('taskTitle').value,
    description: document.getElementById('taskDescription').value,
    duration_minutes: parseInt(document.getElementById('taskDuration').value),
    priority: document.getElementById('taskPriority').value,
    reminder_date: reminderValue ? new Date(reminderValue).toISOString() : null,
    tags: selectedTags
  };

  try {
    const url = taskId ? `${API_URL}/tasks/${taskId}` : `${API_URL}/tasks`;
    const method = taskId ? 'PUT' : 'POST';
    await fetchWithAuth(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    closeTaskModal();
    await loadTasks(currentProject.id);
    await renderCurrentProject();
  } catch (error) {
    console.error('Erreur sauvegarde tâche:', error);
    alert('Erreur lors de la sauvegarde de la tâche. Vérifiez que tous les champs sont remplis correctement.');
  }
});

function editTask(taskId) {
  showTaskModal(taskId);
}

async function deleteTask(taskId) {
  if (!confirm('Supprimer cette tâche ?')) return;
  try {
    await fetchWithAuth(`${API_URL}/tasks/${taskId}`, { method: 'DELETE' });
    await loadTasks(currentProject.id);
    await renderCurrentProject();
  } catch (error) {
    console.error('Erreur suppression tâche:', error);
  }
}

async function toggleTask(taskId) {
  try {
    await fetchWithAuth(`${API_URL}/tasks/${taskId}/toggle`, { method: 'PATCH' });
    await loadTasks(currentProject.id);
    await renderCurrentProject();
  } catch (error) {
    console.error('Erreur toggle tâche:', error);
  }
}

// ============== TIMER ==============

function startTimer(taskId) {
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  const startTime = Date.now();
  const timerInfo = {
    startTime,
    interval: setInterval(() => updateTimerDisplay(taskId, startTime), 1000),
    task
  };

  activeTimers.set(taskId, timerInfo);
  renderTasks();
  showNotification('Timer démarré', `Travail sur: ${task.title}`);

  if (task.duration_minutes > 0) {
    const remainingTime = (task.duration_minutes - task.time_spent_minutes) * 60 * 1000;
    if (remainingTime > 0) {
      timerInfo.endTimeout = setTimeout(() => {
        showNotification('Temps écoulé!', `Le temps estimé pour "${task.title}" est écoulé!`, true);
        playNotificationSound();
      }, remainingTime);
    }
  }
}

function updateTimerDisplay(taskId, startTime) {
  const elapsed = Math.floor((Date.now() - startTime) / 1000);
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  const display = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Mettre à jour le timer
  const timerElement = document.getElementById(`timer-${taskId}`);
  if (timerElement) timerElement.textContent = display;

  // Mettre à jour le temps passé et la progression en temps réel
  const task = tasks.find(t => t.id === taskId);
  if (task) {
    const currentMinutes = Math.floor(elapsed / 60);
    const totalTimeSpent = task.time_spent_minutes + currentMinutes;

    // Mettre à jour le temps passé affiché
    const timeSpentElement = document.getElementById(`time-spent-${taskId}`);
    if (timeSpentElement) {
      timeSpentElement.innerHTML = `<i class="fas fa-hourglass-half"></i> ${totalTimeSpent} min`;
    }

    // Mettre à jour la barre de progression
    if (task.duration_minutes > 0) {
      const progressPercent = Math.min((totalTimeSpent / task.duration_minutes) * 100, 100);
      const progressBar = document.getElementById(`progress-bar-${taskId}`);
      const progressText = document.getElementById(`progress-text-${taskId}`);

      if (progressBar) {
        progressBar.style.width = `${progressPercent}%`;
      }
      if (progressText) {
        progressText.textContent = `${Math.round(progressPercent)}% du temps utilisé`;
      }
    }
  }
}

async function stopTimer(taskId) {
  const timerInfo = activeTimers.get(taskId);
  if (!timerInfo) return;

  clearInterval(timerInfo.interval);
  if (timerInfo.endTimeout) clearTimeout(timerInfo.endTimeout);

  const elapsed = Date.now() - timerInfo.startTime;
  const minutes = Math.round(elapsed / 60000);
  activeTimers.delete(taskId);

  try {
    await fetchWithAuth(`${API_URL}/tasks/${taskId}/add-time`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes })
    });
    await loadTasks(currentProject.id);
    await renderCurrentProject();
    showNotification('Timer arrêté', `${minutes} minute(s) ajoutée(s) à "${timerInfo.task.title}"`);
  } catch (error) {
    console.error('Erreur sauvegarde temps:', error);
  }
}

// ============== TAGS ==============

async function loadTags() {
  try {
    const response = await fetchWithAuth(`${API_URL}/tags`);
    tags = await response.json();
    renderTags();
    renderFilters(); // Mettre à jour les filtres dynamiques
  } catch (error) {
    console.error('Erreur chargement tags:', error);
  }
}

function renderTags() {
  const container = document.getElementById('tagsList');
  if (tags.length === 0) {
    container.innerHTML = '<p class="text-xs text-gray-500 dark:text-gray-400">Aucun tag</p>';
    return;
  }

  container.innerHTML = tags.map(tag => `
    <div class="tag cursor-pointer group relative" style="background-color: ${tag.color}33; color: ${tag.color}; border: 1px solid ${tag.color}">
      ${tag.name}
      <button onclick="deleteTag(${tag.id})" class="ml-1 opacity-0 group-hover:opacity-100 transition">
        <i class="fas fa-times text-xs"></i>
      </button>
    </div>
  `).join('');
}

function showTagModal() {
  document.getElementById('tagModal').classList.remove('hidden');
  document.getElementById('tagForm').reset();
}

function closeTagModal() {
  document.getElementById('tagModal').classList.add('hidden');
}

document.getElementById('tagForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = {
    name: document.getElementById('tagName').value,
    color: document.getElementById('tagColor').value
  };

  try {
    await fetchWithAuth(`${API_URL}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    closeTagModal();
    await loadTags();
  } catch (error) {
    console.error('Erreur création tag:', error);
  }
});

async function deleteTag(tagId) {
  if (!confirm('Supprimer ce tag ?')) return;
  try {
    await fetchWithAuth(`${API_URL}/tags/${tagId}`, { method: 'DELETE' });
    await loadTags();
    if (currentProject) await loadTasks(currentProject.id);
  } catch (error) {
    console.error('Erreur suppression tag:', error);
  }
}

// ============== TYPES DE TÂCHES ==============

async function loadTaskTypes(projectId) {
  if (!projectId) {
    taskTypes = [];
    return;
  }

  try {
    const response = await fetchWithAuth(`${API_URL}/projects/${projectId}/task-types`);
    taskTypes = await response.json();
  } catch (error) {
    console.error('Erreur chargement types de tâches:', error);
  }
}

function renderTaskTypeSelect() {
  const select = document.getElementById('taskType');
  select.innerHTML = '<option value="">Sélectionnez un type...</option>';

  taskTypes.forEach(type => {
    const option = document.createElement('option');
    option.value = type.id;
    option.textContent = type.name;
    option.style.color = type.color;
    select.appendChild(option);
  });
}

// ============== STATISTIQUES ==============

async function showStatsModal() {
  document.getElementById('statsModal').classList.remove('hidden');
  try {
    const response = await fetchWithAuth(`${API_URL}/stats/global`);
    const stats = await response.json();
    renderStats(stats);
  } catch (error) {
    console.error('Erreur chargement stats:', error);
  }
}

function closeStatsModal() {
  document.getElementById('statsModal').classList.add('hidden');
}

function renderStats(stats) {
  const isDark = document.documentElement.classList.contains('dark');
  const textColor = isDark ? '#e5e7eb' : '#374151';

  // Graphique tâches par statut
  const ctx1 = document.getElementById('tasksStatusChart').getContext('2d');
  new Chart(ctx1, {
    type: 'doughnut',
    data: {
      labels: ['Complétées', 'En cours'],
      datasets: [{
        data: [stats.completed_tasks, stats.tasks - stats.completed_tasks],
        backgroundColor: ['#10b981', '#f59e0b']
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: textColor } }
      }
    }
  });

  // Graphique temps par projet
  const ctx2 = document.getElementById('timePerProjectChart').getContext('2d');
  new Chart(ctx2, {
    type: 'pie',
    data: {
      labels: stats.by_project.map(p => p.name),
      datasets: [{
        data: stats.by_project.map(p => p.total_time_spent || 0),
        backgroundColor: stats.by_project.map(p => p.color)
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: textColor } }
      }
    }
  });

  // Graphique progression hebdomadaire
  const ctx3 = document.getElementById('weeklyProgressChart').getContext('2d');
  new Chart(ctx3, {
    type: 'bar',
    data: {
      labels: stats.by_project.map(p => p.name),
      datasets: [{
        label: 'Tâches complétées',
        data: stats.by_project.map(p => p.completed || 0),
        backgroundColor: '#3b82f6'
      }, {
        label: 'Tâches totales',
        data: stats.by_project.map(p => p.total || 0),
        backgroundColor: '#9ca3af'
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: textColor } }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { color: textColor }
        },
        x: {
          ticks: { color: textColor }
        }
      }
    }
  });
}

// ============== HISTORIQUE SESSIONS ==============

async function showSessionsModal() {
  document.getElementById('sessionsModal').classList.remove('hidden');
  try {
    const response = await fetchWithAuth(`${API_URL}/sessions`);
    const sessions = await response.json();
    renderSessions(sessions);
  } catch (error) {
    console.error('Erreur chargement sessions:', error);
  }
}

function closeSessionsModal() {
  document.getElementById('sessionsModal').classList.add('hidden');
}

function renderSessions(sessions) {
  const container = document.getElementById('sessionsList');
  if (sessions.length === 0) {
    container.innerHTML = '<p class="text-gray-500 dark:text-gray-400">Aucune session enregistrée</p>';
    return;
  }

  container.innerHTML = sessions.map(session => {
    const start = new Date(session.start_time);
    const end = session.end_time ? new Date(session.end_time) : null;
    return `
      <div class="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
        <div class="flex justify-between items-start">
          <div>
            <h4 class="font-semibold text-gray-800 dark:text-white">${session.task_title}</h4>
            <p class="text-sm text-gray-600 dark:text-gray-400">Projet: ${session.project_name}</p>
          </div>
          <div class="text-right">
            <p class="text-lg font-bold text-blue-600 dark:text-blue-400">${session.duration_minutes || 0} min</p>
          </div>
        </div>
        <div class="mt-2 text-xs text-gray-500 dark:text-gray-400">
          <i class="fas fa-calendar"></i> ${start.toLocaleDateString('fr-FR')}
          <i class="fas fa-clock ml-3"></i> ${start.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}
          ${end ? ` - ${end.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}` : ' (en cours)'}
        </div>
      </div>
    `;
  }).join('');
}

// ============== RAPPELS ==============

async function checkReminders() {
  try {
    const response = await fetchWithAuth(`${API_URL}/tasks/reminders/upcoming`);
    const tasks = await response.json();

    tasks.forEach(task => {
      const reminderTime = new Date(task.reminder_date).getTime();
      const now = Date.now();
      const diff = reminderTime - now;

      if (diff > 0 && diff <= 5 * 60 * 1000) { // Dans les 5 prochaines minutes
        showNotification(
          '⏰ Rappel de tâche',
          `"${task.title}" est prévu pour ${new Date(task.reminder_date).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}`,
          true
        );
      }
    });
  } catch (error) {
    console.error('Erreur vérification rappels:', error);
  }
}

// ============== NOTIFICATIONS ==============

function showNotification(title, body, requireInteraction = false) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, requireInteraction });
  }
}

function playNotificationSound() {
  const audio = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZURE=');
  audio.play().catch(e => console.log('Impossible de jouer le son:', e));
}

window.addEventListener('beforeunload', (e) => {
  if (activeTimers.size > 0) {
    e.preventDefault();
    e.returnValue = 'Vous avez des timers actifs. Êtes-vous sûr de vouloir quitter?';
  }
});
