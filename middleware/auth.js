const jwt = require('jsonwebtoken');

// Clé secrète pour signer les tokens (À CHANGER en production et stocker dans .env)
const JWT_SECRET = 'votre_cle_secrete_super_securisee_a_changer_en_production';

// Middleware pour vérifier le token JWT
function authenticateToken(req, res, next) {
  // Récupérer le token du header Authorization
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Format: "Bearer TOKEN"

  if (!token) {
    return res.status(401).json({ error: 'Token manquant. Authentification requise.' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Token invalide ou expiré.' });
    }

    // Ajouter les infos utilisateur à la requête
    req.user = user;
    next();
  });
}

// Fonction pour générer un token
function generateToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    email: user.email
  };

  // Token valide pendant 7 jours
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

module.exports = {
  authenticateToken,
  generateToken,
  JWT_SECRET
};
