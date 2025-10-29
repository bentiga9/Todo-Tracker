// Script pour remplacer fetch par fetchWithAuth dans app.js
const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'public', 'app.js');

// Lire le fichier
let content = fs.readFileSync(filePath, 'utf8');

// Compter les occurrences avant remplacement
const beforeCount = (content.match(/await fetch\(/g) || []).length;
console.log(`🔍 Trouvé ${beforeCount} occurrences de "await fetch("`);

// Remplacer fetch( par fetchWithAuth(
// On remplace seulement "await fetch(" pour ne pas toucher aux autres fetch
content = content.replace(/await fetch\(/g, 'await fetchWithAuth(');

// Vérifier combien ont été remplacées
const afterCount = (content.match(/await fetchWithAuth\(/g) || []).length;

// Écrire le fichier
fs.writeFileSync(filePath, content, 'utf8');

console.log(`✅ Remplacé ${afterCount} occurrences !`);
console.log(`📝 Fichier mis à jour: ${filePath}`);
