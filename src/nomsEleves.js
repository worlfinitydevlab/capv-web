// Noms et prenoms des eleves : jamais d'espace au debut ni a la fin, et un seul espace entre deux mots.
// (Des espaces parasites faisaient passer certains noms en tete des listes alphabetiques.)

// Version finale, a enregistrer : « ␣ DOCHARD␣ » -> « DOCHARD », « ANNE␣␣SEPHORA » -> « ANNE SEPHORA ».
export const nettoyerNom = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

// Pendant la frappe : l'espace au debut est refuse et les espaces doubles aussi ; un seul espace a la fin reste permis
// pour pouvoir taper le mot suivant (il est retire en quittant le champ et a l'enregistrement).
export const enSaisie = (v) => String(v == null ? "" : v).replace(/^\s+/, "").replace(/\s+/g, " ");

// Vrai si le nom (ou le prenom) change en etant nettoye.
export const aNettoyer = (v) => nettoyerNom(v) !== String(v == null ? "" : v);
