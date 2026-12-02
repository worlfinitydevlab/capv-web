// Reseau : (1) quand une requete attend plus de 4 secondes, un petit message "Connexion lente" s'affiche (IndicateurReseau.jsx) ;
// (2) une LECTURE (GET/HEAD) qui recoit une erreur de passerelle 502 ou 504 est relancee 2 fois (le client Supabase relance deja seul les coupures de
// connexion et les erreurs 503/520 : on ne double pas ces cas).
// Les ECRITURES (ajout, modification, suppression, fonctions) ne sont JAMAIS relancees : une relance pourrait les enregistrer deux fois.
const attente = new Map();
let compteur = 0;
let lente = false;
let minuteur = null;
let seuil = 4000;
const abonnes = new Set();

function evaluer() {
  const maintenant = Date.now();
  let l = false;
  attente.forEach((debut) => { if (maintenant - debut >= seuil) l = true; });
  if (l !== lente) { lente = l; abonnes.forEach((f) => { try { f(); } catch (e) { /* ignore */ } }); }
  if (attente.size === 0 && minuteur) { clearInterval(minuteur); minuteur = null; }
}
function debuter() {
  const id = ++compteur;
  attente.set(id, Date.now());
  if (!minuteur) minuteur = setInterval(evaluer, 500);
  return id;
}
function terminer(id) { attente.delete(id); evaluer(); }

export function reseauLent() { return lente; }
export function abonnerReseau(f) { abonnes.add(f); return () => { abonnes.delete(f); }; }

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// base = la vraie fonction fetch. options (tests) : { pauses: [600, 1500], seuilLent: 4000 }
export function avecSuivi(base, options) {
  const pauses = (options && options.pauses) || [600, 1500];
  if (options && options.seuilLent) seuil = options.seuilLent;
  return async function fetchAvecSuivi(entree, init) {
    const methode = String((init && init.method) || (entree && typeof entree === "object" && entree.method) || "GET").toUpperCase();
    const lecture = methode === "GET" || methode === "HEAD";
    const id = debuter();
    try {
      for (let essai = 0; ; essai++) {
        const reponse = await base(entree, init);
        if (lecture && essai < pauses.length && (reponse.status === 502 || reponse.status === 504)) { await pause(pauses[essai]); continue; }
        return reponse;
      }
    } finally { terminer(id); }
  };
}
