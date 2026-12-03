// Tableau de bord Pedagogie, vague 2 : calculs PURS (aucune lecture de base ici ; les lectures sont dans pedagogieCharge.js).
//   - "A faire" : eleves sans classe, inscriptions en attente, matieres sans enseignant, controles incomplets, periodes a fermer, fiches incompletes
//   - Evolution des effectifs, admissions sur plusieurs annees, decisions de fin d'annee, corps enseignant
// Regle generale : un chiffre n'est jamais calcule sur des lignes manquantes (si une lecture echoue, l'ecran n'affiche aucun chiffre : voir pedagogieCharge.js).
import { calculerExamen } from "./examenAdmission.js";

export const NB_ANNEES = 5;                 // annees montrees dans les evolutions (l'annee en cours comprise)
export const ZONE = "America/Port-au-Prince";

const bas = (x) => String(x == null ? "" : x).trim().toLowerCase();
const vrai = (v) => v === true || Number(v) === 1;
const nombre = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
export const comparerNoms = (a, b) => String(a || "").localeCompare(String(b || ""), "fr", { sensitivity: "base", numeric: true });
const comparerAnnees = (a, b) => String(a.nom).localeCompare(String(b.nom), "fr", { numeric: true });

// Jour d'aujourd'hui a Port-au-Prince ("2026-12-02"), pas celui du serveur (UTC) : le soir, les deux ne tombent pas le meme jour
export function jourLocal(maintenant) {
  const d = maintenant || new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch (e) { return d.toISOString().slice(0, 10); }
}
const jour10 = (v) => (v ? String(v).slice(0, 10) : "");

// ---------------------------------------------------------------- annees
// annees : [{ id, nom }] ; courante : { id, nom }. Les annees jusqu'a l'annee en cours (jamais une annee future), de la plus ancienne a la plus recente.
export function anneesJusquaCourante(annees, courante, n = NB_ANNEES) {
  if (!courante) return [];
  const liste = (annees || []).filter((y) => y.id === courante.id || comparerAnnees(y, courante) < 0);
  if (!liste.some((y) => y.id === courante.id)) liste.push(courante);
  liste.sort(comparerAnnees);
  return liste.slice(-n);
}
export function anneePrecedente(annees, courante) {
  if (!courante) return null;
  const avant = (annees || []).filter((y) => y.id !== courante.id && comparerAnnees(y, courante) < 0).sort(comparerAnnees);
  return avant.length ? avant[avant.length - 1] : null;
}

// ---------------------------------------------------------------- "A faire"
// eleves : [{ sexe, date_naissance }] des eleves actifs. Une fiche est incomplete sans sexe (M ou F) ou sans date de naissance.
export function fichesIncompletes(eleves) {
  let n = 0;
  for (const e of eleves || []) {
    const sexe = e.sexe === "M" || e.sexe === "F";
    const date = !!String(e.date_naissance == null ? "" : e.date_naissance).trim();
    if (!sexe || !date) n++;
  }
  return n;
}

// matieres d'une classe (class_subjects) : seules les matieres actives comptent
export const matiereActive = (m) => (m.statut || "active") === "active";

// { matieres, classes, heures } : matieres actives sans enseignant, nombre de classes touchees, heures par semaine a pourvoir
export function matieresSansEnseignant(matieres) {
  const classes = new Set();
  let n = 0, heures = 0;
  for (const m of matieres || []) {
    if (!matiereActive(m) || m.employee_uuid) continue;
    n++;
    classes.add(m.class_uuid);
    heures += nombre(m.heures_semaine) || 0;
  }
  return { matieres: n, classes: classes.size, heures: arrondi1(heures) };
}

// Periodes dont la date de fin est passee mais dont la saisie des notes est encore ouverte (non verrouillee)
export function periodesAFermer(periodes, aujourdhui) {
  return (periodes || []).filter((p) => jour10(p.date_fin) && jour10(p.date_fin) < aujourdhui && !vrai(p.verrouillee));
}

// Periodes dont la saisie est ouverte (non verrouillee) : ce sont elles qu'on controle pour les notes manquantes
export const periodesOuvertes = (periodes) => (periodes || []).filter((p) => !vrai(p.verrouillee));

// Un controle est a verifier quand il a eu lieu (date passee ou du jour) ; sans date, seulement s'il a deja des notes (saisie commencee)
export function controleAVerifier(e, aujourdhui, nbRemplis) {
  const d = jour10(e.date_evaluation);
  if (d) return d <= aujourdhui;
  return nbRemplis > 0;
}

// evaluations : [{ id, classeId }] ; remplis : Map(evaluationId -> Set d'eleves ayant une note ou ABS) ; attendus : Map(classeId -> Set d'eleves de la classe)
// -> { controles, notes } : controles a verifier ou il manque au moins une note, et nombre total de notes manquantes
export function controlesIncomplets(evaluations, remplis, attendus, aujourdhui) {
  let controles = 0, notes = 0;
  for (const e of evaluations || []) {
    const att = attendus.get(e.classeId);
    if (!att || !att.size) continue;
    const r = remplis.get(e.id);
    let faits = 0;
    if (r) for (const s of r) if (att.has(s)) faits++;
    if (!controleAVerifier(e, aujourdhui, faits)) continue;
    if (faits < att.size) { controles++; notes += att.size - faits; }
  }
  return { controles, notes };
}

// ---------------------------------------------------------------- evolution des effectifs
// affectationsParAnnee : { [anneeId]: [{ student_uuid, class_uuid }] } ; sexeDe(id) -> "M" | "F" | autre
// -> pour chaque annee : eleves differents assignes a une classe, repartis garcons / filles / non renseigne
export function effectifsParAnnee(annees, affectationsParAnnee, sexeDe) {
  return (annees || []).map((y) => {
    const vus = new Set();
    for (const a of affectationsParAnnee[y.id] || []) if (a.student_uuid) vus.add(a.student_uuid);
    let garcons = 0, filles = 0;
    for (const id of vus) { const s = sexeDe(id); if (s === "M") garcons++; else if (s === "F") filles++; }
    return { id: y.id, nom: y.nom, total: vus.size, garcons, filles, autres: vus.size - garcons - filles };
  });
}

// Remplissage par section pour l'annee en cours : eleves / places, sur les classes dont la capacite est renseignee
// classes : [{ id, nom, capacite, section_uuid }] ; affectations : [{ student_uuid, class_uuid }] de l'annee ; sections : [{ id, nom }]
export function remplissage(classes, affectations, sections) {
  const parClasse = new Map();
  for (const a of affectations || []) {
    if (!a.student_uuid) continue;
    if (!parClasse.has(a.class_uuid)) parClasse.set(a.class_uuid, new Set());
    parClasse.get(a.class_uuid).add(a.student_uuid);
  }
  const nomSection = Object.fromEntries((sections || []).map((s) => [s.id, s.nom]));
  const groupes = new Map();
  let sansCapacite = 0, occupees = 0, places = 0;
  for (const c of classes || []) {
    const cap = nombre(c.capacite) || 0;
    if (cap <= 0) { sansCapacite++; continue; }
    const eff = (parClasse.get(c.id) || new Set()).size;
    const cle = c.section_uuid && nomSection[c.section_uuid] ? c.section_uuid : "_sans";
    if (!groupes.has(cle)) groupes.set(cle, { id: cle, nom: cle === "_sans" ? "Sans section" : nomSection[cle], eleves: 0, places: 0 });
    const g = groupes.get(cle);
    g.eleves += eff; g.places += cap;
    occupees += eff; places += cap;
  }
  const sections2 = [...groupes.values()].sort((a, b) => (a.id === "_sans") - (b.id === "_sans") || comparerNoms(a.nom, b.nom));
  return { sections: sections2, occupees, places, pct: places > 0 ? Math.round((occupees / places) * 100) : null, sansCapacite };
}

// ---------------------------------------------------------------- admissions sur plusieurs annees
export const STATUTS = { attente: "en_attente_examen", admis: "admis", refuse: "refuse" };

export function admissionsParAnnee(annees, inscriptions) {
  const par = {};
  for (const y of annees || []) par[y.id] = { id: y.id, nom: y.nom, admis: 0, refuses: 0, attente: 0 };
  for (const i of inscriptions || []) {
    const p = par[i.academic_year_uuid];
    if (!p) continue;
    if (i.statut_inscription === STATUTS.admis) p.admis++;
    else if (i.statut_inscription === STATUTS.refuse) p.refuses++;
    else if (i.statut_inscription === STATUTS.attente) p.attente++;
  }
  return (annees || []).map((y) => ({ ...par[y.id], decides: par[y.id].admis + par[y.id].refuses }));
}

// Moyenne a l'examen d'admission (sur 10, comme la page Examens d'admission) des candidats dont TOUTES les notes sont saisies.
// configParClasse : { [class_uuid]: { id, moyenne_reussite } } ; matieresParConfig : { [config_id]: [{ id, nom, note_max }] } ; notesParInscription : { [inscription_id]: { [matiere_id]: note } }
// -> { [anneeId]: { moyenne, n } } (une annee sans candidat note n'apparait pas)
export function moyennesExamen(annees, inscriptions, configParClasse, matieresParConfig, notesParInscription) {
  const somme = {}, nb = {};
  const valides = new Set((annees || []).map((y) => y.id));
  for (const i of inscriptions || []) {
    if (!valides.has(i.academic_year_uuid) || !i.classe_souhaitee_uuid) continue;
    const cfg = configParClasse[i.classe_souhaitee_uuid] || null;
    if (!cfg) continue;
    const calc = calculerExamen(cfg, matieresParConfig[cfg.id] || [], notesParInscription[i.id] || {});
    if (calc.moyenne === null || calc.moyenne === undefined) continue;
    somme[i.academic_year_uuid] = (somme[i.academic_year_uuid] || 0) + calc.moyenne;
    nb[i.academic_year_uuid] = (nb[i.academic_year_uuid] || 0) + 1;
  }
  const sortie = {};
  for (const id of Object.keys(nb)) sortie[id] = { moyenne: somme[id] / nb[id], n: nb[id] };
  return sortie;
}

// ---------------------------------------------------------------- decisions de fin d'annee
export const DECISIONS = ["admis", "ailleurs", "maintenu", "exclu"];
export const LIBELLE_DECISION = { admis: "Admis", ailleurs: "Admis ailleurs", maintenu: "Maintenus", exclu: "Exclus" };

// student_decisions : admis | ailleurs | maintenu | exclu ; student_history : admis | maintenu | admis_ailleurs | exclu | en_cours | vide
export function normaliserDecision(v) {
  const d = bas(v);
  if (d === "admis") return "admis";
  if (d === "ailleurs" || d === "admis_ailleurs") return "ailleurs";
  if (d === "maintenu") return "maintenu";
  if (d === "exclu") return "exclu";
  return null;       // "en_cours", vide ou inconnu : pas une decision
}

// decisions : lignes student_decisions de l'annee ; historique : lignes student_history de l'annee (par nom d'annee)
// nomClasseDe(class_uuid) -> nom de classe ; ordre : noms de classes (reglage "ordre_classes"), du plus bas au plus haut
// Un eleve n'est compte qu'une fois : sa decision de fin d'annee prime sur la ligne du parcours scolaire.
export function decisionsDeAnnee({ decisions, historique, nomClasseDe, ordre, assignes }) {
  const parEleve = new Map();
  for (const h of historique || []) {
    const d = normaliserDecision(h.decision);
    if (!d || !h.student_uuid || parEleve.has(h.student_uuid)) continue;
    parEleve.set(h.student_uuid, { decision: d, classe: String(h.classe_nom || "").trim() });
  }
  const vusDec = new Set();
  for (const x of decisions || []) {
    const d = normaliserDecision(x.decision);
    if (!d || !x.student_uuid || vusDec.has(x.student_uuid)) continue;
    vusDec.add(x.student_uuid);
    const avant = parEleve.get(x.student_uuid);
    const nom = (x.class_uuid && nomClasseDe(x.class_uuid)) || (avant && avant.classe) || "";
    parEleve.set(x.student_uuid, { decision: d, classe: nom });
  }
  const total = { admis: 0, ailleurs: 0, maintenu: 0, exclu: 0 };
  const classes = new Map();
  for (const { decision, classe } of parEleve.values()) {
    total[decision]++;
    const cle = bas(classe) || "_inconnue";
    if (!classes.has(cle)) classes.set(cle, { nom: classe || "Classe inconnue", admis: 0, ailleurs: 0, maintenu: 0, exclu: 0, total: 0 });
    const c = classes.get(cle);
    c[decision]++; c.total++;
  }
  const rang = (nom) => { const i = (ordre || []).indexOf(bas(nom)); return i < 0 ? 1e9 : i; };
  const liste = [...classes.values()].sort((a, b) => (a.nom === "Classe inconnue") - (b.nom === "Classe inconnue") || rang(a.nom) - rang(b.nom) || comparerNoms(a.nom, b.nom));
  const nb = parEleve.size;
  let sansDecision = null;
  if (assignes) { sansDecision = 0; for (const id of assignes) if (!parEleve.has(id)) sansDecision++; }
  return { total: nb, tuiles: total, classes: liste, sansDecision };
}

// ---------------------------------------------------------------- corps enseignant
export const arrondi1 = (x) => Math.round((Number(x) + Number.EPSILON) * 10) / 10;

// matieres : class_subjects (toutes) ; employes : [{ id, nom, statut }]
export function corpsEnseignant(matieres, employes) {
  const emp = Object.fromEntries((employes || []).map((e) => [e.id, e]));
  const parEns = new Map();
  let heures = 0, sansHeures = 0, matieresAvecEns = 0;
  for (const m of matieres || []) {
    if (!matiereActive(m) || !m.employee_uuid) continue;
    matieresAvecEns++;
    const h = nombre(m.heures_semaine);
    if (h === null) sansHeures++;
    if (!parEns.has(m.employee_uuid)) parEns.set(m.employee_uuid, { id: m.employee_uuid, heures: 0, matieres: 0, classes: new Set() });
    const t = parEns.get(m.employee_uuid);
    t.heures += h || 0; t.matieres++; t.classes.add(m.class_uuid);
    heures += h || 0;
  }
  const enseignants = [...parEns.values()].map((t) => {
    const e = emp[t.id];
    return { id: t.id, nom: (e && e.nom) || "(enseignant introuvable)", actif: !!e && bas(e.statut) === "actif", heures: arrondi1(t.heures), matieres: t.matieres, classes: t.classes.size };
  }).sort((a, b) => b.heures - a.heures || comparerNoms(a.nom, b.nom));
  return {
    enseignants,
    nbActifs: enseignants.filter((e) => e.actif).length,
    heures: arrondi1(heures),
    sansHeures,
    matieresAvecEns,
    sans: matieresSansEnseignant(matieres)
  };
}

// ---------------------------------------------------------------- affichage (meme format que le bloc Resultats scolaires : espace entre les milliers, virgule decimale)
export function fmtDec(v, d = 1) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const [e, f] = (Math.round(Number(v) * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d).split(".");
  const entier = e.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return f ? entier + "," + f : entier;
}
export const fmtEntier = (v) => (v === null || v === undefined ? "—" : String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
export const fmtHeures = (h) => (h === null || h === undefined ? "—" : fmtDec(h, Number.isInteger(h) ? 0 : 1) + " h");
// "2025-2026" -> "2025-26" (axes serres des graphiques)
export function anneeCourte(nom) {
  const m = /^(\d{4})\s*[-/]\s*(\d{4})$/.exec(String(nom || "").trim());
  return m ? m[1] + "-" + m[2].slice(2) : String(nom || "");
}
