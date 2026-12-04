// Liste des eleves dont la moyenne tombe dans un intervalle (certificats, tableaux d'honneur) : regles pures et reglages de l'ecole.
// Rien ici n'ecrit dans la base ni ne lit le reseau : la page lit les bulletins (comme l'onglet « Bulletin de classe ») et appelle ces fonctions.

export const CLE_INTERVALLES = "moyennes_intervalles";   // pedagogie_reglages : [{ id, nom, min, max }]
export const CLE_COLONNES = "moyennes_colonnes";         // pedagogie_reglages : { ordre: ["nom", ..., "libre:l1"], libres: [{ id, titre }] }

// Colonnes proposees. « libre » = colonne vide que l'ecole nomme elle-meme (Verifie, Signature, Date de remise...).
export const COLONNES = [
  { cle: "num", titre: "N°", aide: "Numéro de ligne", largeur: 6, align: "center" },
  { cle: "nom", titre: "Nom", aide: "Nom de famille", largeur: 24 },
  { cle: "prenom", titre: "Prénom", aide: "Prénom", largeur: 24 },
  { cle: "moyenne", titre: "Moyenne", aide: "Moyenne du contrôle choisi", largeur: 11, align: "center" },
  { cle: "identifiant", titre: "Identifiant", aide: "Numéro identifiant de l'élève dans le système", largeur: 24 },
  { cle: "classe", titre: "Classe", aide: "Classe", largeur: 14 },
  { cle: "salle", titre: "Salle", aide: "Salle de la classe", largeur: 12 },
  { cle: "controle", titre: "Contrôle", aide: "Contrôle (période) de la moyenne", largeur: 16 },
  { cle: "rang", titre: "Rang", aide: "Rang dans la classe pour ce contrôle", largeur: 7, align: "center" },
  { cle: "sexe", titre: "Sexe", aide: "Sexe", largeur: 7, align: "center" },
  { cle: "naissance", titre: "Date de naissance", aide: "Date de naissance", largeur: 16, align: "center" }
];
export const DEFAUT_ORDRE = ["nom", "prenom", "moyenne", "identifiant", "classe", "controle"];
export const MAX_LIBRES = 6;

export const TRIS = [
  ["classe_moyenne", "Classe, puis moyenne (la plus haute d'abord)"],
  ["moyenne", "Moyenne (la plus haute d'abord)"],
  ["classe_nom", "Classe, puis ordre alphabétique"],
  ["nom", "Ordre alphabétique"]
];

const r2 = (x) => Math.round(Number(x) * 100) / 100;
export const lireNombre = (t) => {
  const s = String(t === null || t === undefined ? "" : t).trim().replace(",", ".");
  if (s === "") return NaN;
  const x = Number(s);
  return Number.isFinite(x) ? x : NaN;
};
export const virgule = (x) => (x === null || x === undefined || Number.isNaN(Number(x)) ? "" : String(r2(x).toFixed(2)).replace(".", ","));

// ---------- reglages de l'ecole (JSON dans pedagogie_reglages) ----------
export function lireIntervalles(brut) {
  let l = [];
  try { l = JSON.parse(brut || "[]"); } catch (e) { l = []; }
  if (!Array.isArray(l)) return [];
  const sortie = [];
  for (const x of l) {
    const min = lireNombre(x && x.min), max = lireNombre(x && x.max);
    const nom = String((x && x.nom) || "").replace(/\s+/g, " ").trim();
    if (!nom || !(min >= 0) || !(max >= min)) continue;
    sortie.push({ id: String((x && x.id) || nom), nom, min: r2(min), max: r2(max) });
  }
  return sortie;
}

export function lireColonnes(brut) {
  let c = null;
  try { c = JSON.parse(brut || "null"); } catch (e) { c = null; }
  const libres = [];
  for (const x of (c && Array.isArray(c.libres) ? c.libres : [])) {
    const titre = String((x && x.titre) || "").replace(/\s+/g, " ").trim();
    if (titre && x.id && libres.length < MAX_LIBRES && !libres.some((l) => l.id === String(x.id))) libres.push({ id: String(x.id), titre });
  }
  const connues = new Set(COLONNES.map((k) => k.cle));
  const ordre = [];
  for (const k of (c && Array.isArray(c.ordre) ? c.ordre : DEFAUT_ORDRE)) {
    const cle = String(k);
    const valide = connues.has(cle) || (cle.startsWith("libre:") && libres.some((l) => "libre:" + l.id === cle));
    if (valide && !ordre.includes(cle)) ordre.push(cle);
  }
  // une configuration vide ou illisible retombe sur les colonnes par defaut : jamais un tableau sans colonne
  return { ordre: ordre.length ? ordre : [...DEFAUT_ORDRE], libres: ordre.length ? libres : [] };
}

// colonnes a afficher, dans l'ordre : [{ cle, titre, largeur, align, libre }]
export function colonnesActives(config) {
  const c = config || { ordre: DEFAUT_ORDRE, libres: [] };
  const out = [];
  for (const k of c.ordre) {
    if (k.startsWith("libre:")) {
      const l = (c.libres || []).find((x) => "libre:" + x.id === k);
      if (l) out.push({ cle: k, titre: l.titre, largeur: 18, align: "center", libre: true });
    } else {
      const d = COLONNES.find((x) => x.cle === k);
      if (d) out.push({ ...d, libre: false });
    }
  }
  return out;
}

export function messageIntervalle(min, max) {
  if (Number.isNaN(min) || Number.isNaN(max)) return "Indique la moyenne minimale et la moyenne maximale (par exemple 8 et 10).";
  if (min < 0 || max < 0) return "Une moyenne ne peut pas être négative.";
  if (min > max) return "La moyenne minimale ne peut pas être plus grande que la moyenne maximale.";
  return "";
}

// bornes comprises (8 a 10 inclut 8,00 et 10,00) ; la moyenne du bulletin a deux decimales
export const dansIntervalle = (moyenne, min, max) => moyenne !== null && moyenne !== undefined && r2(moyenne) >= r2(min) - 1e-9 && r2(moyenne) <= r2(max) + 1e-9;

// Une moyenne n'est « complete » que si l'eleve a une note dans chaque matiere de sa classe (sinon elle est calculee sur une partie des matieres)
export function matieresManquantes(data, eleve) {
  const manque = [];
  for (const k of (data && data.categories) || []) for (const m of k.matieres || []) {
    if (!eleve.points || eleve.points[m.id] === undefined || eleve.points[m.id] === null) manque.push(m.nom);
  }
  return manque;
}
export const eleveComplet = (data, eleve) => ((data && data.categories) || []).some((k) => (k.matieres || []).length > 0) && matieresManquantes(data, eleve).length === 0;

// resultats : [{ classe: { id, nom }, controle: { id, nom }, data }] (data = reponse du bulletin de la classe pour ce controle)
// -> { lignes, exclus, evalues, sansMoyenne, base }
//    lignes : eleves dans l'intervalle ; exclus : eleves dans l'intervalle mais dont des notes manquent (non listes sauf si on les inclut)
export function assembler({ resultats, min, max, inclureIncomplets }) {
  const lignes = [], exclus = [];
  let evalues = 0, sansMoyenne = 0, base = null;
  for (const r of resultats) {
    const data = r.data || {};
    if (data.base) base = data.base;
    for (const e of data.eleves || []) {
      if (e.moyenne === null || e.moyenne === undefined) { sansMoyenne++; continue; }
      evalues++;
      if (!dansIntervalle(e.moyenne, min, max)) continue;
      const manque = matieresManquantes(data, e);
      const complet = eleveComplet(data, e);
      const l = {
        cle: r.classe.id + "|" + r.controle.id + "|" + e.id,
        eleveId: e.id, nom: String(e.nom || "").trim(), prenom: String(e.prenom || "").trim(), moyenne: r2(e.moyenne),
        classeId: r.classe.id, classe: r.classe.nom, salle: e.salle || "", controleId: r.controle.id, controle: r.controle.nom, controleOrdre: r.controle.ordre || 0,
        rang: e.rang || null, incomplet: !complet, manquantes: manque
      };
      if (complet || inclureIncomplets) lignes.push(l); else exclus.push(l);
    }
  }
  return { lignes, exclus, evalues, sansMoyenne, base };
}

const collateur = new Intl.Collator("fr", { sensitivity: "base", numeric: true, ignorePunctuation: true });
const nomComplet = (l) => (l.nom + " " + l.prenom).replace(/\s+/g, " ").trim();
const parNom = (a, b) => collateur.compare(nomComplet(a), nomComplet(b));

// ordreClasses : noms dans l'ordre de l'ecole (Regles academiques) ; les classes absentes de cet ordre sont a la fin
export function trier(lignes, tri, ordreClasses) {
  const rang = new Map((ordreClasses || []).map((n, i) => [String(n).trim().toLowerCase(), i]));
  const rc = (l) => (rang.has(String(l.classe).trim().toLowerCase()) ? rang.get(String(l.classe).trim().toLowerCase()) : 1e9);
  const parClasse = (a, b) => rc(a) - rc(b) || collateur.compare(a.classe, b.classe);
  const parControle = (a, b) => (a.controleOrdre || 0) - (b.controleOrdre || 0);
  const copie = [...lignes];
  if (tri === "nom") return copie.sort((a, b) => parNom(a, b) || parClasse(a, b));
  if (tri === "classe_nom") return copie.sort((a, b) => parClasse(a, b) || parControle(a, b) || parNom(a, b));
  if (tri === "moyenne") return copie.sort((a, b) => b.moyenne - a.moyenne || parClasse(a, b) || parControle(a, b) || parNom(a, b));
  return copie.sort((a, b) => parClasse(a, b) || parControle(a, b) || b.moyenne - a.moyenne || parNom(a, b)); // classe_moyenne (defaut)
}

// valeur d'une cellule : pour l'ecran et le PDF (texte) ; pour Excel la moyenne reste un nombre
export function valeurCellule(ligne, cle, numero, supplement) {
  const s = (supplement && supplement[ligne.eleveId]) || {};
  switch (cle) {
    case "num": return String(numero);
    case "nom": return ligne.nom;
    case "prenom": return ligne.prenom;
    case "moyenne": return virgule(ligne.moyenne) + (ligne.incomplet ? " *" : "");
    case "identifiant": return s.identifiant || "";
    case "classe": return ligne.classe;
    case "salle": return ligne.salle || "";
    case "controle": return ligne.controle;
    case "rang": return ligne.rang ? String(ligne.rang) : "";
    case "sexe": return s.sexe || "";
    case "naissance": return s.naissance || "";
    default: return ""; // colonne libre : vide, a remplir a la main
  }
}

export function dateFr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso || "");
}

export function nomFichier({ min, max, controles, annee }) {
  const nettoyer = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9,.-]+/g, "").replace(/,/g, "-");
  const borne = (x) => String(r2(x)).replace(".", "-");
  return "Moyennes_" + borne(min) + "_a_" + borne(max) + (controles.length ? "_" + controles.map(nettoyer).join("_") : "") + (annee ? "_" + nettoyer(annee) : "");
}
