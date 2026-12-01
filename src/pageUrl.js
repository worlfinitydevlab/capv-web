// Rafraichissement (F5) : le module ouvert est memorise dans l'adresse du navigateur, sous la forme  #/espace/page
// (exemple : capverp.com/#/pedagogie/saisie-notes). Rien n'est envoye au serveur : la partie apres # reste dans le navigateur.
// L'adresse ne donne aucun droit : la page lue ici reste soumise au controle des permissions de l'application.

const ESPACES = ["finance", "pedagogie", "discipline"];
const FORME = /^#\/(finance|pedagogie|discipline)\/([a-z0-9_-]{1,60})$/;

function lire() {
  try { return FORME.exec(window.location.hash || ""); } catch (e) { return null; }
}

// Espace note dans l'adresse (ou null)
export function espaceDeLUrl() {
  const m = lire();
  return m && ESPACES.includes(m[1]) ? m[1] : null;
}

// Page notee dans l'adresse, seulement si elle fait partie des pages connues du menu (sinon null)
export function pageDeLUrl(pagesConnues) {
  const m = lire();
  return m && Array.isArray(pagesConnues) && pagesConnues.includes(m[2]) ? m[2] : null;
}

// Met l'adresse a jour sans ajouter d'entree dans l'historique (le bouton Retour garde son comportement actuel)
export function ecrirePageUrl(espace, page) {
  try {
    if (!ESPACES.includes(espace) || !/^[a-z0-9_-]{1,60}$/.test(String(page))) return;
    const h = "#/" + espace + "/" + page;
    if (window.location.hash !== h) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + h);
  } catch (e) { /* adresse non modifiable : le rafraichissement reviendra simplement au tableau de bord */ }
}

// Deconnexion : on oublie le module, la prochaine connexion repart du tableau de bord
export function effacerPageUrl() {
  try {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  } catch (e) { /* ignore */ }
}
